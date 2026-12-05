import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, profileInvites } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

describe.concurrent('decision.acceptProposalInvite', () => {
  it('should add user as Member of the decision process when accepting a proposal invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const profileData = new TestProfileUserDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal' },
    });

    const invitee = await profileData.createStandaloneUser();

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

    profileData.trackProfileInvite(invitee.email, proposal.profileId);

    const caller = await createAuthenticatedCaller(invitee.email);
    await caller.decision.acceptProposalInvite({
      profileId: proposal.profileId,
    });

    // Assert: user is a profileUser of the proposal profile
    const proposalProfileUser = await db.query.profileUsers.findFirst({
      where: {
        profileId: proposal.profileId,
        authUserId: invitee.authUserId,
      },
    });
    expect(proposalProfileUser).toBeDefined();
    expect(proposalProfileUser?.profileId).toBe(proposal.profileId);
    expect(proposalProfileUser?.authUserId).toBe(invitee.authUserId);

    // Assert: proposal invite was marked as accepted
    const updatedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });
    expect(updatedInvite?.acceptedOn).not.toBeNull();

    // Assert: user is a profileUser of the decision process profile with Member role
    const decisionProfileUser = await db.query.profileUsers.findFirst({
      where: {
        profileId: instance.profileId,
        authUserId: invitee.authUserId,
      },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(decisionProfileUser).toBeDefined();
    expect(decisionProfileUser?.roles).toHaveLength(1);
    expect(decisionProfileUser?.roles[0]?.accessRole.id).toBe(ROLES.MEMBER.id);
  });

  it('should skip decision membership if user is already a member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const profileData = new TestProfileUserDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal' },
    });

    // Create invitee and grant them access to the decision process first
    const invitee = await profileData.createStandaloneUser();
    await testData.grantProfileAccess(
      instance.profileId,
      invitee.authUserId,
      invitee.email,
      false, // Member role
    );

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

    profileData.trackProfileInvite(invitee.email, proposal.profileId);

    const caller = await createAuthenticatedCaller(invitee.email);
    await caller.decision.acceptProposalInvite({
      profileId: proposal.profileId,
    });

    // Assert: proposal profileUser was still created
    const proposalProfileUser = await db.query.profileUsers.findFirst({
      where: {
        profileId: proposal.profileId,
        authUserId: invitee.authUserId,
      },
    });
    expect(proposalProfileUser).toBeDefined();
    expect(proposalProfileUser?.profileId).toBe(proposal.profileId);

    // Assert: proposal invite was marked as accepted
    const updatedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });
    expect(updatedInvite?.acceptedOn).not.toBeNull();

    // Assert: no duplicate profileUser entries for the decision process
    const decisionProfileUsers = await db.query.profileUsers.findMany({
      where: {
        profileId: instance.profileId,
        authUserId: invitee.authUserId,
      },
    });

    expect(decisionProfileUsers).toHaveLength(1);
  });

  it('should accept an existing pending decision invite instead of creating a new membership', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const profileData = new TestProfileUserDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal' },
    });

    const invitee = await profileData.createStandaloneUser();

    // Insert a pending invite for the decision process profile
    const [decisionInvite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: instance.profileId,
        profileEntityType: EntityType.DECISION,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
      })
      .returning();

    if (!decisionInvite) {
      throw new Error('Failed to create decision invite');
    }

    profileData.trackProfileInvite(invitee.email, instance.profileId);

    // Insert a pending invite for the proposal profile
    const [proposalInvite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: proposal.profileId,
        profileEntityType: EntityType.PROPOSAL,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
      })
      .returning();

    if (!proposalInvite) {
      throw new Error('Failed to create proposal invite');
    }

    profileData.trackProfileInvite(invitee.email, proposal.profileId);

    const caller = await createAuthenticatedCaller(invitee.email);
    await caller.decision.acceptProposalInvite({
      profileId: proposal.profileId,
    });

    // Assert: proposal invite was marked as accepted
    const updatedProposalInvite = await db.query.profileInvites.findFirst({
      where: { id: proposalInvite.id },
    });
    expect(updatedProposalInvite?.acceptedOn).not.toBeNull();

    // Assert: decision process invite was also accepted
    const updatedDecisionInvite = await db.query.profileInvites.findFirst({
      where: { id: decisionInvite.id },
    });
    expect(updatedDecisionInvite?.acceptedOn).not.toBeNull();

    // Assert: user is a profileUser of the decision process with the invite's role
    const decisionProfileUser = await db.query.profileUsers.findFirst({
      where: {
        profileId: instance.profileId,
        authUserId: invitee.authUserId,
      },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(decisionProfileUser).toBeDefined();
    expect(decisionProfileUser?.roles).toHaveLength(1);
    expect(decisionProfileUser?.roles[0]?.accessRole.id).toBe(ROLES.MEMBER.id);
  });

  it('should fail when user is already a member of the proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const profileData = new TestProfileUserDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal' },
    });

    // Create invitee and grant them access to the proposal profile first
    const invitee = await profileData.createStandaloneUser();
    await testData.grantProfileAccess(
      proposal.profileId,
      invitee.authUserId,
      invitee.email,
      false,
    );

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

    profileData.trackProfileInvite(invitee.email, proposal.profileId);

    const caller = await createAuthenticatedCaller(invitee.email);

    await expect(
      caller.decision.acceptProposalInvite({
        profileId: proposal.profileId,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'CommonError' },
    });
  });

  it('should fail when invite does not exist', async ({
    task,
    onTestFinished,
  }) => {
    const profileData = new TestProfileUserDataManager(task.id, onTestFinished);
    const invitee = await profileData.createStandaloneUser();

    const caller = await createAuthenticatedCaller(invitee.email);

    await expect(
      caller.decision.acceptProposalInvite({
        profileId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toMatchObject({
      cause: { name: 'NotFoundError' },
    });
  });

  it('should fail when invite is already accepted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const profileData = new TestProfileUserDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Test Proposal' },
    });

    const invitee = await profileData.createStandaloneUser();

    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: proposal.profileId,
        profileEntityType: EntityType.PROPOSAL,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
        acceptedOn: new Date().toISOString(),
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    profileData.trackProfileInvite(invitee.email, proposal.profileId);

    const caller = await createAuthenticatedCaller(invitee.email);

    await expect(
      caller.decision.acceptProposalInvite({
        profileId: proposal.profileId,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'NotFoundError' },
    });
  });

  it('grants the decision role onto an anonymous visibility row instead of a named sibling', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const profileData = new TestProfileUserDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance;
    await testData.makeDecisionPublic(instance.profileId);

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Visibility invite' },
    });

    const invitee = await profileData.createStandaloneUser();
    const inviteeCaller = await createAuthenticatedCaller(invitee.email);

    // The invitee chose anonymity on the decision first: a role-free
    // visibility row with the pseudonym and no email.
    const visibility = await inviteeCaller.decision.setProcessVisibility({
      processInstanceId: instance.instance.id,
      isAnonymous: true,
    });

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

    profileData.trackProfileInvite(invitee.email, proposal.profileId);

    await inviteeCaller.decision.acceptProposalInvite({
      profileId: proposal.profileId,
    });

    // The role landed on the visibility row itself. A second row carrying
    // the account's name or email would stand beside the pseudonym in the
    // member listing and link them.
    const decisionRows = await db.query.profileUsers.findMany({
      where: {
        profileId: instance.profileId,
        authUserId: invitee.authUserId,
      },
      with: { roles: true },
    });
    expect(decisionRows).toHaveLength(1);
    expect(decisionRows[0]).toMatchObject({
      isAnonymous: true,
      name: visibility.name,
      email: null,
    });
    expect(decisionRows[0]?.roles.length).toBeGreaterThan(0);
  });
});

describeDecisionAccessTierGating('acceptProposalInvite', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'no-JWT should not reach this' },
      });

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.acceptProposalInvite({ profileId: proposal.profileId }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'anon should bounce' },
      });

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.acceptProposalInvite({ profileId: proposal.profileId }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'anon should bounce' },
      });

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.acceptProposalInvite({ profileId: proposal.profileId }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const profileData = new TestProfileUserDataManager(
        task.id,
        onTestFinished,
      );

      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;
      const proposal = await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instance.instance.id,
        proposalData: { title: 'Common-JWT invitee accepts' },
      });

      const invitee = await profileData.createStandaloneUser();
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
      profileData.trackProfileInvite(invitee.email, proposal.profileId);

      const caller = await callers.networkJwt(invitee.email);

      await caller.decision.acceptProposalInvite({
        profileId: proposal.profileId,
      });

      const profileUser = await db.query.profileUsers.findFirst({
        where: {
          profileId: proposal.profileId,
          authUserId: invitee.authUserId,
        },
      });
      expect(profileUser).toBeDefined();
    },
  ),
});
