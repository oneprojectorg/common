import { Channels } from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, profileInvites } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { describe, expect, it } from 'vitest';

import {
  deletePendingDecisionInvites,
  loadMemberGrants,
  loadPendingDecisionInvite,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../test/helpers/phaseInviteeTestUtils';
import {
  createChannelRecordingCaller,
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

describe.concurrent('profile.declineInvite on a decision', () => {
  it('keeps the decision membership, the role and the phase membership of a member who declines a stale invite', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminEmail,
      adminCaller,
      decisionProfileId,
      createMemberEmail,
    } = await setupInviteePhase(task, onTestFinished);
    const memberEmail = await createMemberEmail();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: memberEmail,
    });
    const [member, admin] = await Promise.all([
      db.query.users.findFirst({
        where: { email: memberEmail },
        columns: { authUserId: true },
      }),
      db.query.users.findFirst({
        where: { email: adminEmail },
        columns: { profileId: true },
      }),
    ]);
    if (!member || !admin?.profileId) {
      throw new Error('Expected the member and the admin accounts');
    }
    // Inviting an existing member is blocked, so the stale invite is seeded.
    const [staleInvite] = await db
      .insert(profileInvites)
      .values({
        email: memberEmail,
        profileId: decisionProfileId,
        profileEntityType: EntityType.DECISION,
        invitedBy: admin.profileId,
      })
      .returning({ id: profileInvites.id });
    if (!staleInvite) {
      throw new Error('Failed to create the stale invite');
    }
    onTestFinished(() =>
      deletePendingDecisionInvites({ decisionProfileId, email: memberEmail }),
    );
    const loadGrants = async () => ({
      decision: await loadMemberGrants({
        profileId: decisionProfileId,
        authUserId: member.authUserId,
      }),
      phase: await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: member.authUserId,
      }),
    });
    const before = await loadGrants();
    expect(before.decision).toHaveLength(1);
    expect(before.decision[0]?.roleCount).toBeGreaterThan(0);
    expect(before.phase).toHaveLength(1);
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(memberEmail);

    await caller.profile.declineInvite({ inviteId: staleInvite.id });

    expect(await loadGrants()).toEqual(before);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: memberEmail,
      }),
    ).toEqual([]);
    expect(mutationChannels).toEqual([
      Channels.profileMembers(decisionProfileId),
    ]);
  });

  it('takes a person who is not a member of the decision off every phase of it, and off no phase of another decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, addPhase, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const secondPhase = await addPhase();
    const other = await setupInviteePhase(
      { id: `${task.id}-other` },
      onTestFinished,
    );
    const account = await createAccount();
    onTestFinished(() =>
      deletePendingDecisionInvites({
        decisionProfileId: other.decisionProfileId,
        email: account.email,
      }),
    );
    for (const phaseId of [phase.id, secondPhase.id]) {
      await adminCaller.decision.addPhaseInvitee({
        phaseId,
        email: account.email,
      });
    }
    await other.adminCaller.decision.addPhaseInvitee({
      phaseId: other.phase.id,
      email: account.email,
    });
    const invite = await loadPendingDecisionInvite({
      decisionProfileId,
      email: account.email,
    });
    const loadPhaseGrants = (profileId: string) =>
      loadMemberGrants({ profileId, authUserId: account.authUserId });
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      account.email,
    );

    await caller.profile.declineInvite({ inviteId: invite.id });

    expect(await loadPhaseGrants(phase.profileId)).toEqual([]);
    expect(await loadPhaseGrants(secondPhase.profileId)).toEqual([]);
    expect(await loadPhaseGrants(other.phase.profileId)).toHaveLength(1);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId: other.decisionProfileId,
        email: account.email,
      }),
    ).toHaveLength(1);
    expect(mutationChannels).toHaveLength(3);
    expect(new Set(mutationChannels)).toEqual(
      new Set([
        Channels.profileMembers(decisionProfileId),
        Channels.profileMembers(phase.profileId),
        Channels.profileMembers(secondPhase.profileId),
      ]),
    );
  });

  it('refuses an invite the person accepted, and keeps their phase membership', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const invite = await loadPendingDecisionInvite({
      decisionProfileId,
      email: account.email,
    });
    const { caller } = await createChannelRecordingCaller(account.email);
    await caller.profile.acceptInvite({ inviteId: invite.id });

    await expect(
      caller.profile.declineInvite({ inviteId: invite.id }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ).toHaveLength(1);
    expect(
      await loadMemberGrants({
        profileId: decisionProfileId,
        authUserId: account.authUserId,
      }),
    ).toHaveLength(1);
  });

  it('lets one of an accept and a decline sent together win, and keeps the phase membership only for a person who joined', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const invite = await loadPendingDecisionInvite({
      decisionProfileId,
      email: account.email,
    });
    const [{ caller: acceptCaller }, { caller: declineCaller }] =
      await Promise.all([
        createChannelRecordingCaller(account.email),
        createChannelRecordingCaller(account.email),
      ]);

    const [accepted, declined] = await Promise.allSettled([
      acceptCaller.profile.acceptInvite({ inviteId: invite.id }),
      declineCaller.profile.declineInvite({ inviteId: invite.id }),
    ]);

    expect(
      [accepted.status, declined.status].filter(
        (status) => status === 'fulfilled',
      ),
    ).toHaveLength(1);
    const [decisionGrants, phaseGrants] = await Promise.all([
      loadMemberGrants({
        profileId: decisionProfileId,
        authUserId: account.authUserId,
      }),
      loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ]);
    const joinedCount = accepted.status === 'fulfilled' ? 1 : 0;
    expect(decisionGrants).toHaveLength(joinedCount);
    expect(phaseGrants).toHaveLength(joinedCount);
  });

  it('refuses the place held on a phase, and leaves it', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createNewcomer } =
      await setupInviteePhase(task, onTestFinished);
    const newcomer = createNewcomer();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: newcomer.email,
    });
    await newcomer.signUp();
    const held = await loadPendingDecisionInvite({
      decisionProfileId: phase.profileId,
      email: newcomer.email,
    });
    const { caller } = await createChannelRecordingCaller(newcomer.email);

    await expect(
      caller.profile.declineInvite({ inviteId: held.id }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(
      await loadPendingDecisionInvites({
        decisionProfileId: phase.profileId,
        email: newcomer.email,
      }),
    ).toMatchObject([{ id: held.id }]);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: newcomer.email,
      }),
    ).toHaveLength(1);
  });

  it('removes no membership when the declined invite is to an organization', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createAccount } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const testData = new TestProfileUserDataManager(
      `${task.id}-org`,
      onTestFinished,
    );
    const { profile: organizationProfile, adminUser } =
      await testData.createProfile({ users: { admin: 1 } });
    const [organizationInvite] = await db
      .insert(profileInvites)
      .values({
        email: account.email,
        profileId: organizationProfile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning({ id: profileInvites.id });
    if (!organizationInvite) {
      throw new Error('Failed to create the organization invite');
    }
    testData.trackProfileInvite(account.email, organizationProfile.id);
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      account.email,
    );

    await caller.profile.declineInvite({ inviteId: organizationInvite.id });

    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ).toHaveLength(1);
    expect(mutationChannels).toEqual([
      Channels.profileMembers(organizationProfile.id),
    ]);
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
