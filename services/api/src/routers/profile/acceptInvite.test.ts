import { getProfileAccessRoles } from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, eventOutbox, profileInvites } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { Events, event } from '@op/events';
import { checkPermission } from 'access-zones';
import { and, eq, sql } from 'drizzle-orm';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import {
  createAuthenticatedCaller,
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import profileRouter from './index';

describe.concurrent('profile.acceptInvite', () => {
  const createCaller = createCallerFactory(profileRouter);

  it('should successfully accept a valid pending invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with an admin user (the inviter)
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user who will be invited
    const invitee = await testData.createStandaloneUser();

    // Create a pending invite for the invitee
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

    // Track invite for cleanup
    testData.trackProfileInvite(invitee.email, profile.id);

    // Accept the invite as the invitee
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({
      inviteId: invite.id,
    });

    // Verify the profileUser was created
    expect(result).toBeDefined();
    expect(result.profileId).toBe(profile.id);
    expect(result.authUserId).toBe(invitee.authUserId);
    expect(result.email).toBe(invitee.email);

    // Verify the role was assigned
    const profileUserWithRoles = await db.query.profileUsers.findFirst({
      where: { id: result.id },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(profileUserWithRoles?.roles).toHaveLength(1);
    expect(profileUserWithRoles?.roles[0]?.accessRole.id).toBe(ROLES.MEMBER.id);

    // Verify the invite was marked as accepted
    const updatedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });

    expect(updatedInvite?.acceptedOn).not.toBeNull();
  });

  it('makes the invitee of an invite without a role a member who holds exactly the bits the invite names, and none when it names none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });
    const zoneName = fc.constantFrom('profile', 'decisions', 'admin');
    // A zone that names no bit stores no row, and a plain integer is almost
    // never 0.
    const bits = fc.oneof(
      { weight: 1, arbitrary: fc.constant(0) },
      { weight: 4, arbitrary: fc.integer({ min: 0, max: 0b11_1111_1111 }) },
    );
    const permissions = fc.dictionary(zoneName, bits);
    const invitePermissions = fc.option(permissions, { nil: null });

    await fc.assert(
      fc.asyncProperty(
        invitePermissions,
        permissions,
        fc.boolean(),
        async (named, asked, asksWithinGrant) => {
          const granted = named ?? {};
          // Bits asked at random are almost never all granted.
          const needed = asksWithinGrant
            ? Object.fromEntries(
                Object.entries(granted).map(([zone, held]) => [
                  zone,
                  held & (asked[zone] ?? held),
                ]),
              )
            : asked;
          const invitee = await testData.createStandaloneUser();
          testData.trackProfileInvite(invitee.email, profile.id);

          const [invite] = await db
            .insert(profileInvites)
            .values({
              email: invitee.email,
              profileId: profile.id,
              profileEntityType: EntityType.ORG,
              accessRoleId: null,
              metadata: named && { permissions: named },
              invitedBy: adminUser.userProfileId,
            })
            .returning();
          if (!invite) {
            throw new Error('Failed to create invite');
          }

          const { session } = await createIsolatedSession(invitee.email);
          const caller = createCaller(
            await createTestContextWithSession(session),
          );
          const member = await caller.acceptInvite({ inviteId: invite.id });

          const stored = await db.query.profileUsers.findFirst({
            where: { id: member.id },
            with: {
              roles: true,
              zonePermissions: {
                with: { accessZone: { columns: { name: true } } },
              },
            },
          });
          expect(stored?.roles).toHaveLength(0);
          expect(
            Object.fromEntries(
              (stored?.zonePermissions ?? []).map((row) => [
                row.accessZone.name,
                row.permission,
              ]),
            ),
          ).toEqual(
            Object.fromEntries(
              Object.entries(granted).filter(([, held]) => held !== 0),
            ),
          );

          const roles = await getProfileAccessRoles({
            user: { id: invitee.authUserId },
            profileId: profile.id,
          });
          expect(checkPermission(needed, roles)).toBe(
            Object.entries(needed).every(
              ([zone, wanted]) => ((granted[zone] ?? 0) & wanted) === wanted,
            ),
          );
        },
      ),
      // A run takes about 0.2 s.
      { numRuns: 20, examples: [[null, { profile: 1 }, false]] },
    );
  });

  it('should fail when invite does not exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create a standalone user
    const user = await testData.createStandaloneUser();

    // Try to accept a non-existent invite
    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.acceptInvite({
        inviteId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'NotFoundError',
      },
    });
  });

  it('should fail when invite is already accepted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user
    const user = await testData.createStandaloneUser();

    // Create an already-accepted invite
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: user.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
        acceptedOn: new Date().toISOString(), // Already accepted
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(user.email, profile.id);

    // Try to accept the already-accepted invite
    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.acceptInvite({
        inviteId: invite.id,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ConflictError',
      },
    });
  });

  it('should fail when user email does not match invite email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a user who will try to accept the invite
    const user = await testData.createStandaloneUser();

    // Create invite for a different email
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: 'different-email@oneproject.org',
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite('different-email@oneproject.org', profile.id);

    // Try to accept an invite meant for a different email
    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.acceptInvite({
        inviteId: invite.id,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'UnauthorizedError',
      },
    });
  });

  it('should not change the member role when an existing member accepts an invite for another role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Given: a profile with an existing member
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const existingMember = memberUsers[0];
    if (!existingMember) {
      throw new Error('Failed to create member user');
    }

    // Given: an invite for the member with a different (higher) role
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: existingMember.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.ADMIN.id, // A stale invite that offers an upgrade
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(existingMember.email, profile.id);

    // When: the existing member accepts the invite
    const { session } = await createIsolatedSession(existingMember.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({ inviteId: invite.id });

    // Then: the existing membership is returned and its role is unchanged
    expect(result.id).toBe(existingMember.profileUserId);

    const profileUserWithRoles = await db.query.profileUsers.findFirst({
      where: { id: result.id },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(profileUserWithRoles?.roles).toHaveLength(1);
    expect(profileUserWithRoles?.roles[0]?.accessRole.id).toBe(ROLES.MEMBER.id);
  });

  it('should resolve the pending invite when the user is already a member of the profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Given: a profile whose member set already includes the invitee
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const member = memberUsers[0];
    if (!member) {
      throw new Error('Failed to create member user');
    }

    // Given: a stale pending invite for that member (e.g. created before
    // membership existed, or left behind after a partial accept)
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: member.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(member.email, profile.id);

    // When: the existing member accepts the invite
    const { session } = await createIsolatedSession(member.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({ inviteId: invite.id });

    // Then: accepting succeeds and returns the existing membership
    // (no duplicate profileUser row is created)
    const memberships = await db.query.profileUsers.findMany({
      where: { profileId: profile.id, authUserId: member.authUserId },
    });

    expect(memberships).toHaveLength(1);
    expect(result.id).toBe(member.profileUserId);

    // Then: the invite is marked accepted so it no longer appears as pending
    const updatedInvite = await db.query.profileInvites.findFirst({
      where: { id: invite.id },
    });

    expect(updatedInvite?.acceptedOn).not.toBeNull();
  });

  it('should handle case-insensitive email matching', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user (email will be lowercase)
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

    // Accept invite - should work despite case difference
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({
      inviteId: invite.id,
    });

    expect(result).toBeDefined();
    expect(result.profileId).toBe(profile.id);
  });

  it('should assign the correct role from the invite', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // Create profile with admin
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    // Create a standalone user
    const invitee = await testData.createStandaloneUser();

    // Create invite with ADMIN role
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: profile.id,
        profileEntityType: EntityType.ORG,
        accessRoleId: ROLES.ADMIN.id, // Invite as admin
        invitedBy: adminUser.userProfileId,
      })
      .returning();

    if (!invite) {
      throw new Error('Failed to create invite');
    }

    testData.trackProfileInvite(invitee.email, profile.id);

    // Accept the invite
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.acceptInvite({
      inviteId: invite.id,
    });

    // Verify the ADMIN role was assigned
    const profileUserWithRoles = await db.query.profileUsers.findFirst({
      where: { id: result.id },
      with: {
        roles: {
          with: {
            accessRole: true,
          },
        },
      },
    });

    expect(profileUserWithRoles?.roles).toHaveLength(1);
    expect(profileUserWithRoles?.roles[0]?.accessRole.id).toBe(ROLES.ADMIN.id);
  });

  it('refuses an invite the person declined, and creates no membership', async ({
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

    await expect(
      caller.acceptInvite({ inviteId: invite.id }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(
      await db.query.profileUsers.findFirst({
        where: { profileId: profile.id, authUserId: invitee.authUserId },
      }),
    ).toBeUndefined();
  });
});

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';

describeAccessTierGating('profile.acceptInvite', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.acceptInvite({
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
        caller.profile.acceptInvite({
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
        caller.profile.acceptInvite({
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
        caller.profile.acceptInvite({
          inviteId: '00000000-0000-0000-0000-000000000000',
        }),
      );
    },
  ),
});

// Not concurrent: a concurrent suite beside this one would send events too.
describe('profile.acceptInvite role invites', () => {
  const createCaller = createCallerFactory(profileRouter);

  it(
    'emits the role change for a decision invite and not for an organisation invite',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const decisionData = new TestDecisionsDataManager(
        task.id,
        onTestFinished,
      );
      const setup = await decisionData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const decisionProfileId = setup.instance.profileId;
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1 },
        type: EntityType.ORG,
      });
      const invitee = await testData.createStandaloneUser();
      testData.trackProfileInvite(invitee.email, decisionProfileId);
      testData.trackProfileInvite(invitee.email, profile.id);
      const [decisionInvite, organizationInvite] = await db
        .insert(profileInvites)
        .values([
          {
            email: invitee.email,
            profileId: decisionProfileId,
            profileEntityType: EntityType.DECISION,
            accessRoleId: ROLES.ADMIN.id,
            invitedBy: setup.organization.profileId,
          },
          {
            email: invitee.email,
            profileId: profile.id,
            profileEntityType: EntityType.ORG,
            accessRoleId: ROLES.ADMIN.id,
            invitedBy: adminUser.userProfileId,
          },
        ])
        .returning();
      if (!decisionInvite || !organizationInvite) {
        throw new Error('Failed to create invites');
      }

      const { session } = await createIsolatedSession(invitee.email);
      const caller = createCaller(await createTestContextWithSession(session));

      vi.mocked(event.send).mockClear();
      await caller.acceptInvite({ inviteId: organizationInvite.id });
      expect(vi.mocked(event.send).mock.calls).toEqual([]);

      await caller.acceptInvite({ inviteId: decisionInvite.id });
      expect(vi.mocked(event.send).mock.calls).toEqual([
        [
          {
            name: Events.decisionMemberRolesChanged.name,
            data: {
              decisionProfileId,
              authUserId: invitee.authUserId,
              addedRoleIds: [ROLES.ADMIN.id],
              removedRoleIds: [],
            },
          },
        ],
      ]);
    },
  );
});

describe.concurrent('profile.acceptInvite accepts at once', () => {
  const createCaller = createCallerFactory(profileRouter);

  it('accepts a role invite once when two accepts arrive at once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });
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
      })
      .returning();
    if (!invite) {
      throw new Error('Failed to create invite');
    }

    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));
    const results = await Promise.allSettled([
      caller.acceptInvite({ inviteId: invite.id }),
      caller.acceptInvite({ inviteId: invite.id }),
    ]);

    const memberships = await db.query.profileUsers.findMany({
      where: { profileId: profile.id, authUserId: invitee.authUserId },
      with: { roles: true },
    });
    expect(memberships).toHaveLength(1);
    expect(
      memberships.flatMap((membership) =>
        membership.roles.map((role) => role.accessRoleId),
      ),
    ).toEqual([ROLES.MEMBER.id]);
    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { cause: { name: 'ConflictError' } } });
  });

  it('adds one decision membership when a proposal invite and a decision invite are accepted at once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await decisionData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const decisionProfileId = setup.instance.profileId;
    const proposal = await decisionData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Test Proposal' },
    });
    const invitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(invitee.email, decisionProfileId);
    testData.trackProfileInvite(invitee.email, proposal.profileId);
    const [decisionInvite, proposalInvite] = await db
      .insert(profileInvites)
      .values([
        {
          email: invitee.email,
          profileId: decisionProfileId,
          profileEntityType: EntityType.DECISION,
          accessRoleId: ROLES.ADMIN.id,
          invitedBy: setup.organization.profileId,
        },
        {
          email: invitee.email,
          profileId: proposal.profileId,
          profileEntityType: EntityType.PROPOSAL,
          accessRoleId: ROLES.MEMBER.id,
          invitedBy: setup.organization.profileId,
        },
      ])
      .returning();
    if (!decisionInvite || !proposalInvite) {
      throw new Error('Failed to create invites');
    }

    const caller = await createAuthenticatedCaller(invitee.email);
    const acceptProposalInvite = () =>
      caller.decision.acceptProposalInvite({ profileId: proposal.profileId });
    const acceptDecisionInvite = () =>
      caller.profile.acceptInvite({ inviteId: decisionInvite.id });
    const readMemberships = (profileId: string) =>
      db.query.profileUsers.findMany({
        where: { profileId, authUserId: invitee.authUserId },
        with: { roles: true },
      });

    const [proposalResult, decisionResult] = await Promise.allSettled([
      acceptProposalInvite(),
      acceptDecisionInvite(),
    ]);

    const decisionMemberships = await readMemberships(decisionProfileId);
    expect(decisionMemberships).toHaveLength(1);
    expect(
      decisionMemberships.flatMap((membership) =>
        membership.roles.map((role) => role.accessRoleId),
      ),
    ).toEqual([ROLES.ADMIN.id]);

    // The loser retries; a conflict means the winner already accepted for it.
    const expectConflict = (error: unknown) =>
      expect(error).toMatchObject({ cause: { name: 'ConflictError' } });
    if (proposalResult.status === 'rejected') {
      await acceptProposalInvite().catch(expectConflict);
    }
    if (decisionResult.status === 'rejected') {
      await acceptDecisionInvite().catch(expectConflict);
    }

    expect(await readMemberships(decisionProfileId)).toHaveLength(1);
    expect(await readMemberships(proposal.profileId)).toHaveLength(1);
    const invites = await db.query.profileInvites.findMany({
      where: { id: { in: [decisionInvite.id, proposalInvite.id] } },
    });
    expect(invites.map((invite) => invite.acceptedOn)).not.toContain(null);
  });
});

describe.concurrent('profile.acceptInvite decision/joined event', () => {
  const createCaller = createCallerFactory(profileRouter);

  const joinedPayloads = (inviteId: string) =>
    db
      .select({ payload: eventOutbox.payload })
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.decisionJoined.name),
          sql`${eventOutbox.payload}->>'inviteId' = ${inviteId}`,
        ),
      )
      .then((rows) => rows.map(({ payload }) => payload));

  const seedInvites = async (
    task: { id: string },
    onTestFinished: (fn: () => void | Promise<void>) => void,
  ) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await decisionData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const decisionProfileId = setup.instance.profileId;
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
      type: EntityType.ORG,
    });
    const invitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(invitee.email, decisionProfileId);
    testData.trackProfileInvite(invitee.email, profile.id);
    const [decisionInvite, organizationInvite] = await db
      .insert(profileInvites)
      .values([
        {
          email: invitee.email,
          profileId: decisionProfileId,
          profileEntityType: EntityType.DECISION,
          accessRoleId: ROLES.MEMBER.id,
          invitedBy: setup.organization.profileId,
        },
        {
          email: invitee.email,
          profileId: profile.id,
          profileEntityType: EntityType.ORG,
          accessRoleId: ROLES.MEMBER.id,
          invitedBy: adminUser.userProfileId,
        },
      ])
      .returning();
    if (!decisionInvite || !organizationInvite) {
      throw new Error('Failed to create invites');
    }
    const { session } = await createIsolatedSession(invitee.email);
    const caller = createCaller(await createTestContextWithSession(session));

    return {
      caller,
      decisionProfileId,
      decisionInvite,
      organizationInvite,
      invitee,
    };
  };

  it('writes one event when a person accepts an invite to a decision', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, decisionProfileId, decisionInvite, invitee } =
      await seedInvites(task, onTestFinished);

    await caller.acceptInvite({ inviteId: decisionInvite.id });

    expect(await joinedPayloads(decisionInvite.id)).toEqual([
      {
        decisionProfileId,
        joinedProfileId: invitee.userProfileId,
        inviteId: decisionInvite.id,
      },
    ]);
  });

  it('writes no event when a person accepts an invite to an org', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, organizationInvite } = await seedInvites(
      task,
      onTestFinished,
    );

    await caller.acceptInvite({ inviteId: organizationInvite.id });

    expect(await joinedPayloads(organizationInvite.id)).toEqual([]);
  });

  it('writes no event when a member accepts a stale invite to the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, decisionProfileId, decisionInvite, invitee } =
      await seedInvites(task, onTestFinished);
    await caller.acceptInvite({ inviteId: decisionInvite.id });
    const [staleInvite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: decisionProfileId,
        profileEntityType: EntityType.DECISION,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: decisionProfileId,
      })
      .returning();
    if (!staleInvite) {
      throw new Error('Failed to create the stale invite');
    }

    await caller.acceptInvite({ inviteId: staleInvite.id });

    expect(await joinedPayloads(staleInvite.id)).toEqual([]);
  });
});
