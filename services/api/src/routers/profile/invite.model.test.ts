import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { OPURLConfig } from '@op/core';
import { db } from '@op/db/client';
import {
  EntityType,
  ProcessStatus,
  allowList,
  profileInvites,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { Events } from '@op/events';
import { randomUUID } from 'crypto';
import { eq, inArray } from 'drizzle-orm';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { invitesSentPayloads } from '../../test/helpers/invitesSentPayloads';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import { inviteProfileUserRouter } from './invite';

type Role = 'Member' | 'Admin';

type Entry =
  | { kind: 'account'; allowListed: boolean; role: Role }
  | { kind: 'noAccount'; allowListed: boolean; role: Role }
  | { kind: 'member'; invited: boolean; role: Role }
  | { kind: 'pending'; hasAccount: boolean; role: Role }
  | { kind: 'repeat'; of: number; role: Role }
  | { kind: 'recased'; of: number; role: Role };

type Person = { email: string; authUserId: string; userProfileId: string };

type Target = {
  sent: string;
  email: string;
  roleId: string;
  account: Person | undefined;
  isMember: boolean;
  hasPending: boolean;
  allowListed: boolean;
};

type Scenario = {
  profileId: string;
  profileType: EntityType;
  profileName: string;
  processId: string | null;
  inviter: { profileId: string; name: string };
  members: Person[];
  memberAuthUserIds: string[];
  caller: ReturnType<typeof createCaller>;
};

const PENDING_REASON = 'User already has a pending invite to this profile';
const MEMBER_REASON = 'User is already a member of this profile';
const MAX_BATCH = 6;
const ROLE_IDS: Record<Role, string> = {
  Member: ROLES.MEMBER.id,
  Admin: ROLES.ADMIN.id,
};
const FIXTURE_ROLE_ID = ROLES.ADMIN.id;

const createCaller = createCallerFactory(inviteProfileUserRouter);

// The shape event.send received when the invite sent its event directly.
const sentInviteEvents = async (profileId: string) =>
  (await invitesSentPayloads(profileId)).map((data) => [
    { name: Events.profileInviteSent.name, data },
  ]);

const role = fc.constantFrom<Role>('Member', 'Admin');
const freshEntry = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('account' as const),
      allowListed: fc.boolean(),
      role,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('noAccount' as const),
      allowListed: fc.boolean(),
      role,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('member' as const),
      invited: fc.boolean(),
      role,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('pending' as const),
      hasAccount: fc.boolean(),
      role,
    }),
  },
);
const laterEntry = fc.oneof(
  { weight: 5, arbitrary: freshEntry },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('repeat' as const),
      of: fc.nat(MAX_BATCH),
      role,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('recased' as const),
      of: fc.nat(MAX_BATCH),
      role,
    }),
  },
);
// A repeat needs an earlier entry, so the first entry is never one.
const batch = fc
  .tuple(freshEntry, fc.array(laterEntry, { maxLength: MAX_BATCH - 1 }))
  .map(([first, later]): Entry[] => [first, ...later]);

const examples: Array<[Entry[], boolean, string | undefined]> = [
  // Every repeat of a stored email, in either case, with another role.
  [
    [
      { kind: 'account', allowListed: false, role: 'Member' },
      { kind: 'recased', of: 0, role: 'Admin' },
      { kind: 'repeat', of: 0, role: 'Admin' },
      { kind: 'noAccount', allowListed: false, role: 'Admin' },
      { kind: 'recased', of: 3, role: 'Member' },
      { kind: 'repeat', of: 4, role: 'Member' },
    ],
    false,
    'Join us',
  ],
  // Nothing is invitable, and a member's pending invite decides the reason.
  [
    [
      { kind: 'member', invited: true, role: 'Member' },
      { kind: 'member', invited: false, role: 'Admin' },
      { kind: 'pending', hasAccount: true, role: 'Member' },
      { kind: 'recased', of: 0, role: 'Admin' },
      { kind: 'repeat', of: 1, role: 'Member' },
      { kind: 'recased', of: 2, role: 'Admin' },
    ],
    false,
    undefined,
  ],
  // Rejected emails stand between a stored email and its repeat.
  [
    [
      { kind: 'noAccount', allowListed: true, role: 'Admin' },
      { kind: 'pending', hasAccount: false, role: 'Member' },
      { kind: 'member', invited: false, role: 'Member' },
      { kind: 'account', allowListed: true, role: 'Member' },
      { kind: 'recased', of: 0, role: 'Member' },
      { kind: 'repeat', of: 3, role: 'Admin' },
    ],
    true,
    'Join us',
  ],
  // The repeat alone, on a decision profile.
  [
    [
      { kind: 'account', allowListed: false, role: 'Admin' },
      { kind: 'recased', of: 0, role: 'Member' },
    ],
    true,
    undefined,
  ],
];

describe.concurrent('profile.invite role invites', () => {
  it(
    'treats a batch of role invites as dev did',
    { concurrent: false, timeout: 180_000 },
    async ({ task, onTestFinished }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const decisionData = new TestDecisionsDataManager(
        task.id,
        onTestFinished,
      );

      const { profile, adminUser, memberUsers } = await testData.createProfile({
        users: { admin: 1, member: MAX_BATCH },
        type: EntityType.ORG,
      });
      const accounts: Person[] = [];
      for (let i = 0; i < MAX_BATCH; i++) {
        accounts.push(await testData.createStandaloneUser('example.com'));
      }

      const setup = await decisionData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
        status: ProcessStatus.PUBLISHED,
      });
      const decisionProfileId = setup.instance.profileId;
      for (const member of memberUsers) {
        await decisionData.grantProfileAccess(
          decisionProfileId,
          member.authUserId,
          member.email,
          false,
        );
      }

      const organization = await createScenario({
        profileId: profile.id,
        profileType: EntityType.ORG,
        processId: null,
        inviterAuthUserId: adminUser.authUserId,
        inviterEmail: adminUser.email,
        members: memberUsers,
      });
      const decision = await createScenario({
        profileId: decisionProfileId,
        profileType: EntityType.DECISION,
        processId: setup.instance.instance.id,
        inviterAuthUserId: setup.user.id,
        inviterEmail: setup.userEmail,
        members: memberUsers,
      });

      await fc.assert(
        fc.asyncProperty(
          batch,
          fc.boolean(),
          fc.option(fc.constant('Join us'), { nil: undefined }),
          async (entries, onDecision, personalMessage) => {
            const scenario = onDecision ? decision : organization;
            const targets = resolveTargets({
              entries,
              accounts,
              members: scenario.members,
              createEmail: () =>
                `${task.id}-${randomUUID().slice(0, 8)}@example.com`,
            });
            const uniqueTargets = [
              ...new Map(
                targets.map((target) => [target.email, target]),
              ).values(),
            ];
            const fixtureInvites = uniqueTargets
              .filter((target) => target.hasPending)
              .map((target) => ({
                email: target.email,
                profileId: scenario.profileId,
                profileEntityType: scenario.profileType,
                accessRoleId: FIXTURE_ROLE_ID,
                invitedBy: scenario.inviter.profileId,
              }));
            // A member is on the allow list from sign-up.
            const fixtureAllowListEmails = uniqueTargets
              .filter((target) => target.allowListed && !target.isMember)
              .map((target) => target.email);
            const expected = modelInvite(targets);

            try {
              if (fixtureInvites.length > 0) {
                await db.insert(profileInvites).values(fixtureInvites);
              }
              if (fixtureAllowListEmails.length > 0) {
                await db
                  .insert(allowList)
                  .values(fixtureAllowListEmails.map((email) => ({ email })));
              }

              const result = await scenario.caller.invite({
                invitations: targets.map((target) => ({
                  email: target.sent,
                  roleId: target.roleId,
                })),
                profileId: scenario.profileId,
                personalMessage,
              });
              const sent = await sentInviteEvents(scenario.profileId);

              expect(result).toEqual({
                success: expected.stored.length > 0,
                message: modelMessage(expected.stored.length, targets.length),
                processId: scenario.processId,
                details: {
                  successful: expected.stored.map((target) => target.email),
                  failed: expected.failed,
                  existingUserAuthIds: expected.stored.flatMap((target) =>
                    target.account ? [target.account.authUserId] : [],
                  ),
                },
              });

              const rows = await db.query.profileInvites.findMany({
                where: { profileId: scenario.profileId },
              });
              expect(rows.map(toInviteShape).sort(byEmail)).toEqual(
                [
                  ...fixtureInvites.map((invite) => ({
                    email: invite.email,
                    profileEntityType: scenario.profileType,
                    accessRoleId: FIXTURE_ROLE_ID,
                    metadata: null,
                    acceptedOn: null,
                    notifiedAt: null,
                    invitedBy: scenario.inviter.profileId,
                    inviteeProfileId: null,
                    message: null,
                  })),
                  ...expected.stored.map((target) => ({
                    email: target.email,
                    profileEntityType: scenario.profileType,
                    accessRoleId: target.roleId,
                    metadata: null,
                    acceptedOn: null,
                    notifiedAt: null,
                    invitedBy: scenario.inviter.profileId,
                    inviteeProfileId: target.account?.userProfileId ?? null,
                    message: personalMessage ?? null,
                  })),
                ].sort(byEmail),
              );

              expect(await readMemberAuthUserIds(scenario.profileId)).toEqual(
                scenario.memberAuthUserIds,
              );

              const allowListRows = await db.query.allowList.findMany({
                where: { email: { in: targets.map((target) => target.email) } },
              });
              expect(
                allowListRows
                  .map((row) => ({
                    email: row.email,
                    organizationId: row.organizationId,
                    metadata: row.metadata,
                  }))
                  .sort(byEmail),
              ).toEqual(
                uniqueTargets
                  .filter(
                    (target) =>
                      target.allowListed ||
                      expected.stored.some(
                        (stored) => stored.email === target.email,
                      ),
                  )
                  .map((target) => ({
                    email: target.email,
                    organizationId: null,
                    metadata: null,
                  }))
                  .sort(byEmail),
              );

              expect(sent).toEqual(
                expected.stored.length === 0
                  ? []
                  : [
                      [
                        {
                          name: Events.profileInviteSent.name,
                          data: {
                            senderProfileId: scenario.inviter.profileId,
                            inviteIds: expected.stored.map(
                              (target) =>
                                rows.find((row) => row.email === target.email)
                                  ?.id,
                            ),
                            invitations: expected.stored.map((target) => ({
                              email: target.email,
                              inviterName: scenario.inviter.name,
                              profileName: scenario.profileName,
                              inviteUrl: OPURLConfig('APP').ENV_URL,
                              personalMessage,
                            })),
                          },
                        },
                      ],
                    ],
              );
            } finally {
              // The pools are reused, so every run starts from the same rows.
              await db
                .delete(profileInvites)
                .where(eq(profileInvites.profileId, scenario.profileId));
              const addedAllowListEmails = uniqueTargets
                .filter((target) => !target.isMember)
                .flatMap((target) => [target.email, target.sent]);
              if (addedAllowListEmails.length > 0) {
                await db
                  .delete(allowList)
                  .where(inArray(allowList.email, addedAllowListEmails));
              }
            }
          },
        ),
        // A run takes about 30 ms, and the examples count as runs.
        { numRuns: 24, examples },
      );
    },
  );

  it(
    'sends the invite event dev sent',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1 },
        type: EntityType.ORG,
      });
      const account = await testData.createStandaloneUser();
      const newEmail = `${task.id}-${randomUUID().slice(0, 8)}@example.com`;
      testData.trackProfileInvite(account.email, profile.id);
      testData.trackProfileInvite(newEmail, profile.id);

      const inviterProfile = await db.query.profiles.findFirst({
        where: { id: adminUser.userProfileId },
      });
      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      await caller.invite({
        invitations: [
          { email: account.email, roleId: ROLES.MEMBER.id },
          { email: newEmail, roleId: ROLES.ADMIN.id },
        ],
        profileId: profile.id,
        personalMessage: 'Join us',
      });
      const sent = await sentInviteEvents(profile.id);

      const rows = await db.query.profileInvites.findMany({
        where: { profileId: profile.id },
      });
      const shared = {
        inviterName: inviterProfile?.name || adminUser.email,
        profileName: profile.name,
        inviteUrl: OPURLConfig('APP').ENV_URL,
        personalMessage: 'Join us',
      };
      expect(rows).toHaveLength(2);
      // The outbox stores JSON, so a key dev sent as undefined is absent.
      expect(sent).toEqual([
        [
          {
            name: 'profile/invites-sent',
            data: {
              senderProfileId: adminUser.userProfileId,
              inviteIds: [
                rows.find((row) => row.email === account.email)?.id,
                rows.find((row) => row.email === newEmail)?.id,
              ],
              invitations: [
                { email: account.email, ...shared },
                { email: newEmail, ...shared },
              ],
            },
          },
        ],
      ]);
    },
  );

  it(
    'links a proposal invite to the proposal',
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
        status: ProcessStatus.PUBLISHED,
      });
      const proposal = await decisionData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: 'Test Proposal' },
      });
      const account = await testData.createStandaloneUser();
      testData.trackProfileInvite(account.email, proposal.profileId);

      const { session } = await createIsolatedSession(setup.userEmail);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.invite({
        invitations: [{ email: account.email, roleId: ROLES.MEMBER.id }],
        profileId: proposal.profileId,
      });
      const sent = await sentInviteEvents(proposal.profileId);

      expect(result.processId).toBe(setup.instance.instance.id);
      expect(sent).toEqual([
        [
          expect.objectContaining({
            data: expect.objectContaining({
              invitations: [
                expect.objectContaining({
                  email: account.email,
                  inviteUrl: `${OPURLConfig('APP').ENV_URL}/decisions/${setup.instance.slug}/proposal/${proposal.profileId}/invite`,
                }),
              ],
            }),
          }),
        ],
      ]);
    },
  );

  it('answers NotFound for a missing profile to a non-member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const outsider = await testData.createStandaloneUser();
    const { session } = await createIsolatedSession(outsider.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.invite({
        invitations: [{ email: 'someone@example.com', roleId: randomUUID() }],
        profileId: randomUUID(),
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('answers Unauthorized to a non-member before it checks the role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile } = await testData.createProfile({ users: { admin: 1 } });
    const outsider = await testData.createStandaloneUser();
    const { session } = await createIsolatedSession(outsider.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.invite({
        invitations: [{ email: 'someone@example.com', roleId: randomUUID() }],
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(
      await db.query.profileInvites.findMany({
        where: { profileId: profile.id },
      }),
    ).toHaveLength(0);
  });
});

/**
 * What dev's `inviteUsersToProfile` did with a batch, but for one intended
 * change: dev failed the whole call when a batch repeated a stored email.
 */
function modelInvite(targets: Target[]) {
  const stored: Target[] = [];
  const failed: Array<{ email: string; reason: string }> = [];
  const repeats: Array<{ email: string; reason: string }> = [];

  for (const target of targets) {
    if (target.hasPending) {
      failed.push({ email: target.email, reason: PENDING_REASON });
    } else if (target.isMember) {
      failed.push({ email: target.email, reason: MEMBER_REASON });
    } else if (stored.some((earlier) => earlier.email === target.email)) {
      repeats.push({ email: target.email, reason: PENDING_REASON });
    } else {
      stored.push(target);
    }
  }

  // The repeats are reported after the insert, so after every other failure.
  return { stored, failed: [...failed, ...repeats] };
}

function modelMessage(successCount: number, total: number) {
  if (successCount === total) {
    return `All ${total} invitation${total > 1 ? 's' : ''} sent successfully`;
  }
  if (successCount > 0) {
    return `${successCount} of ${total} invitations sent successfully`;
  }
  return 'No invitations were sent successfully';
}

/** Gives each entry an email in the state its kind names. */
function resolveTargets({
  entries,
  accounts,
  members,
  createEmail,
}: {
  entries: Entry[];
  accounts: Person[];
  members: Person[];
  createEmail: () => string;
}): Target[] {
  const unusedAccounts = [...accounts];
  const unusedMembers = [...members];
  const take = (pool: Person[]) => {
    const person = pool.shift();
    if (!person) {
      throw new Error('The batch is longer than the pool');
    }
    return person;
  };

  const targets: Target[] = [];
  for (const entry of entries) {
    const roleId = ROLE_IDS[entry.role];

    if (entry.kind === 'repeat' || entry.kind === 'recased') {
      const earlier = targets[entry.of % Math.max(targets.length, 1)];
      if (!earlier) {
        throw new Error('A repeat needs an earlier entry');
      }
      targets.push({
        ...earlier,
        roleId,
        sent:
          entry.kind === 'recased' ? earlier.sent.toUpperCase() : earlier.sent,
      });
      continue;
    }

    const account =
      entry.kind === 'member'
        ? take(unusedMembers)
        : entry.kind === 'account' ||
            (entry.kind === 'pending' && entry.hasAccount)
          ? take(unusedAccounts)
          : undefined;
    const email = (account?.email ?? createEmail()).toLowerCase();
    targets.push({
      sent: email,
      email,
      roleId,
      account,
      isMember: entry.kind === 'member',
      hasPending:
        entry.kind === 'pending' || (entry.kind === 'member' && entry.invited),
      allowListed:
        entry.kind === 'member' ||
        ((entry.kind === 'account' || entry.kind === 'noAccount') &&
          entry.allowListed),
    });
  }
  return targets;
}

async function createScenario({
  profileId,
  profileType,
  processId,
  inviterAuthUserId,
  inviterEmail,
  members,
}: {
  profileId: string;
  profileType: EntityType;
  processId: string | null;
  inviterAuthUserId: string;
  inviterEmail: string;
  members: Person[];
}): Promise<Scenario> {
  const [profile, inviterUser] = await Promise.all([
    db.query.profiles.findFirst({ where: { id: profileId } }),
    db.query.users.findFirst({
      where: { authUserId: inviterAuthUserId },
      with: { profile: true },
    }),
  ]);
  if (profile?.type !== profileType || !inviterUser?.profile) {
    throw new Error('Failed to read the profile and its inviter');
  }

  const invites = await db.query.profileInvites.findMany({
    where: { profileId },
  });
  if (invites.length > 0) {
    throw new Error('Expected a profile without invites');
  }

  const { session } = await createIsolatedSession(inviterEmail);
  return {
    profileId,
    profileType,
    profileName: profile.name,
    processId,
    inviter: {
      profileId: inviterUser.profile.id,
      name: inviterUser.profile.name || inviterEmail,
    },
    members,
    memberAuthUserIds: await readMemberAuthUserIds(profileId),
    caller: createCaller(await createTestContextWithSession(session)),
  };
}

async function readMemberAuthUserIds(profileId: string) {
  const members = await db.query.profileUsers.findMany({
    where: { profileId },
    columns: { authUserId: true },
  });
  return members.map((member) => member.authUserId).sort();
}

function toInviteShape(row: typeof profileInvites.$inferSelect) {
  return {
    email: row.email,
    profileEntityType: row.profileEntityType,
    accessRoleId: row.accessRoleId,
    metadata: row.metadata,
    acceptedOn: row.acceptedOn,
    notifiedAt: row.notifiedAt,
    invitedBy: row.invitedBy,
    inviteeProfileId: row.inviteeProfileId,
    message: row.message,
  };
}

function byEmail(a: { email: string }, b: { email: string }) {
  return a.email < b.email ? -1 : a.email > b.email ? 1 : 0;
}
