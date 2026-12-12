import {
  decisionPermission,
  getProfileAccessRoles,
  getProfileIdsWithDecisionPermission,
} from '@op/common';
import { getPresetRules } from '@op/common/client';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProcessStatus,
  decisionsVoteSubmissions,
  profileUserPermissionsOnAccessZones,
} from '@op/db/schema';
import { event } from '@op/events';
import { checkPermission, collapseRoles, permission } from 'access-zones';
import fc from 'fast-check';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it, vi } from 'vitest';

import {
  createJoinedInvitee,
  createJoinedOffList,
  joinDecision,
  loadMemberGrants,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

describe.concurrent('access of a phase invitee', () => {
  it('counts an invitee who joined as an eligible voter beside the members', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      decisionProfileId,
      createAccount,
      createMemberEmail,
    } = await setupInviteePhase(task, onTestFinished, 'voting');
    await createMemberEmail();
    const loadEligibleCount = async () =>
      (
        await adminCaller.decision.getVotingProgress({
          processInstanceId: phase.processInstanceId,
        })
      ).participantsEligibleCount;
    const memberCount = await loadEligibleCount();

    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    // Invited, but not yet a member of the decision.
    expect(await loadEligibleCount()).toBe(memberCount);

    await joinDecision({ decisionProfileId, email: account.email });
    expect(await loadEligibleCount()).toBe(memberCount + 1);

    // The flag set to true counts as the unset flag does.
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: true },
    });
    expect(await loadEligibleCount()).toBe(memberCount + 1);
  });

  it('counts every member of the decision as an eligible voter once its voting phase is open, while it is current and after', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished, 'voting');
    const { phase, adminCaller } = setup;
    const instanceId = phase.processInstanceId;
    await setup.addPhase('results');
    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });
    await createJoinedOffList(setup);
    const loadEligibleCount = async () =>
      (
        await adminCaller.decision.getVotingProgress({
          processInstanceId: instanceId,
        })
      ).participantsEligibleCount;
    const setInviteOnly = (inviteOnly: boolean) =>
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly },
      });
    const memberCount = await loadEligibleCount();

    await setInviteOnly(false);
    expect(await loadEligibleCount()).toBe(memberCount + 1);

    await adminCaller.decision.transitionFromPhase({ instanceId });
    expect(await loadEligibleCount()).toBe(memberCount + 1);

    await setInviteOnly(true);
    expect(await loadEligibleCount()).toBe(memberCount);
  });

  it('gives a member off the list nothing from a current phase whose invite-only flag is unset or true', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished, 'voting');
    const { phase, adminCaller, decisionProfileId } = setup;
    const offList = await createJoinedOffList(setup);
    const loadHeld = async () =>
      collapseRoles(
        await getProfileAccessRoles({
          user: { id: offList.authUserId },
          profileId: decisionProfileId,
        }),
      )['decisions'];

    expect(await loadHeld()).toBe(permission.READ);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: true },
    });
    expect(await loadHeld()).toBe(permission.READ);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: false },
    });
    expect(await loadHeld()).toBe(permission.READ | decisionPermission.VOTE);
  });

  it('gives a member off the list the action of an open phase only while it is the current phase', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished, 'voting');
    const { phase, adminCaller, decisionProfileId } = setup;
    const instanceId = phase.processInstanceId;
    const review = await setup.addPhase('review', 1);
    await setup.addPhase('results', 2);
    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });
    const offList = await createJoinedOffList(setup);
    const loadHeld = async () =>
      collapseRoles(
        await getProfileAccessRoles({
          user: { id: offList.authUserId },
          profileId: decisionProfileId,
        }),
      )['decisions'];
    const loadIsReviewer = async () =>
      (
        await getProfileIdsWithDecisionPermission({
          decisionProfileId,
          permission: decisionPermission.REVIEW,
        })
      ).includes(offList.userProfileId);

    await adminCaller.decision.updatePhase({
      phaseId: review.id,
      data: { inviteOnly: false },
    });
    expect(await loadHeld()).toBe(permission.READ);
    expect(await loadIsReviewer()).toBe(false);

    await adminCaller.decision.transitionFromPhase({ instanceId });
    expect(await loadHeld()).toBe(permission.READ | decisionPermission.REVIEW);
    expect(await loadIsReviewer()).toBe(true);

    await adminCaller.decision.transitionFromPhase({ instanceId });
    expect(await loadHeld()).toBe(permission.READ);
    expect(await loadIsReviewer()).toBe(false);
  });

  it('gives an invitee of an open phase the actions of its rules, not the bits on their row', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished, 'voting');
    const { phase, adminCaller, decisionProfileId } = setup;
    const invitee = await createJoinedInvitee(setup);
    const loadHeld = async () =>
      collapseRoles(
        await getProfileAccessRoles({
          user: { id: invitee.authUserId },
          profileId: decisionProfileId,
        }),
      )['decisions'];

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { rules: getPresetRules('review'), inviteOnly: false },
    });
    expect(await loadHeld()).toBe(permission.READ | decisionPermission.REVIEW);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: true },
    });
    expect(await loadHeld()).toBe(permission.READ | decisionPermission.VOTE);
  });

  it('gives the public and a non-member nothing from an open phase', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished, 'voting');
    const { phase, adminCaller, decisionProfileId } = setup;
    await new TestDecisionsDataManager(
      task.id,
      onTestFinished,
    ).makeDecisionPublic(decisionProfileId, permission.READ);
    const offList = await createJoinedOffList(setup);
    const nonMember = await setup.createAccount();
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: false },
    });
    const loadHeld = async (user?: { id: string }) =>
      collapseRoles(
        await getProfileAccessRoles({ user, profileId: decisionProfileId }),
      )['decisions'];

    expect(await loadHeld({ id: offList.authUserId })).toBe(
      permission.READ | decisionPermission.VOTE,
    );
    expect(await loadHeld()).toBe(permission.READ);
    expect(await loadHeld({ id: nonMember.authUserId })).toBe(permission.READ);
  });

  it('gives an invitee of a public decision the action of the phase only once they joined', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    // The public may read. Reading makes nobody a member of the decision.
    await new TestDecisionsDataManager(
      task.id,
      onTestFinished,
    ).makeDecisionPublic(decisionProfileId, permission.READ);
    const account = await createAccount();
    const mayVote = async () =>
      checkPermission(
        { decisions: decisionPermission.VOTE },
        await getProfileAccessRoles({
          user: { id: account.authUserId },
          profileId: decisionProfileId,
        }),
      );

    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    expect(await mayVote()).toBe(false);

    await joinDecision({ decisionProfileId, email: account.email });
    expect(await mayVote()).toBe(true);
  });

  it('keeps an invitee who voted in the turnout after the decision moves on from voting', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, addPhase, createAccount } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    await addPhase('results');
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    await joinDecision({ decisionProfileId, email: account.email });
    // Mirrors the row `submitVote` writes; the voting rules are not under test.
    await db.insert(decisionsVoteSubmissions).values({
      processInstanceId: phase.processInstanceId,
      submittedByProfileId: account.userProfileId,
      voteData: {
        schemaVersion: '1.0.0',
        schemaType: 'simple',
        submissionMetadata: { timestamp: new Date().toISOString() },
        validationSignature: 'test-signature',
      },
    });
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });
    const loadTurnout = async () => {
      const { participantsVotedCount, participantsEligibleCount } =
        await adminCaller.decision.getVotingProgress({
          processInstanceId: phase.processInstanceId,
        });
      return { participantsVotedCount, participantsEligibleCount };
    };

    const whileVoting = await loadTurnout();
    expect(whileVoting.participantsVotedCount).toBe(1);

    await adminCaller.decision.transitionFromPhase({
      instanceId: phase.processInstanceId,
    });

    // The invite list of the voting phase still counts on the results phase.
    expect(await loadTurnout()).toEqual(whileVoting);
  });

  // Counts calls on the global event.send mock, which a sibling's beforeEach clears.
  it(
    'has the review assignments of a person refreshed when they are added to a phase',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const { phase, adminCaller, decisionProfileId, createAccount } =
        await setupInviteePhase(task, onTestFinished, 'review');
      const account = await createAccount();
      const countRefreshes = () =>
        vi.mocked(event.send).mock.calls.filter(([sent]) =>
          isDeepStrictEqual(sent, {
            name: 'decision/member-roles-changed',
            data: {
              decisionProfileId,
              authUserId: account.authUserId,
              addedRoleIds: [],
              removedRoleIds: [],
            },
          }),
        ).length;
      const refreshesBefore = countRefreshes();

      await adminCaller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: account.email,
      });

      await vi.waitFor(() =>
        expect(countRefreshes()).toBe(refreshesBefore + 1),
      );
    },
  );

  // Counts calls on the global event.send mock, which a sibling's beforeEach clears.
  it(
    'has the review assignments of every member refreshed when the current review phase opens',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const setup = await setupInviteePhase(task, onTestFinished, 'review');
      const { phase, adminCaller, decisionProfileId } = setup;
      const member = await createJoinedOffList(setup);
      const countRefreshes = () =>
        vi.mocked(event.send).mock.calls.filter(([sent]) =>
          isDeepStrictEqual(sent, {
            name: 'decision/member-roles-changed',
            data: {
              decisionProfileId,
              authUserId: member.authUserId,
              addedRoleIds: [],
              removedRoleIds: [],
            },
          }),
        ).length;

      // A draft has no review assignments to refresh.
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly: false },
      });
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly: true },
      });
      await adminCaller.decision.updateDecisionInstance({
        instanceId: phase.processInstanceId,
        status: ProcessStatus.PUBLISHED,
      });
      const refreshesBefore = countRefreshes();

      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly: false },
      });
      await vi.waitFor(() =>
        expect(countRefreshes()).toBe(refreshesBefore + 1),
      );

      // Saving the same flag again changes nobody.
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly: false },
      });
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly: true },
      });
      await vi.waitFor(() =>
        expect(countRefreshes()).toBe(refreshesBefore + 2),
      );

      // The rules of an invite-only phase change nobody off its list.
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rules: { reviews: { submit: false } } },
      });
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly: false },
      });
      // Open with no reviews, then with them, then without again.
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rules: { reviews: { submit: true } } },
      });
      await vi.waitFor(() =>
        expect(countRefreshes()).toBe(refreshesBefore + 3),
      );
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rules: { reviews: { submit: false } } },
      });
      await vi.waitFor(() =>
        expect(countRefreshes()).toBe(refreshesBefore + 4),
      );
    },
  );

  it('keeps what an invitee holds when the rules of the phase change', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createAccount } = await setupInviteePhase(
      task,
      onTestFinished,
      'voting',
    );
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        rules: { ...getPresetRules('review'), proposals: { submit: true } },
      },
    });

    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ).toMatchObject([
      {
        roleCount: 0,
        permissions: { decisions: permission.READ | decisionPermission.VOTE },
      },
    ]);
  });

  it('gives a person with no account the actions the phase had when they were added', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createNewcomer } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    const newcomer = createNewcomer();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: newcomer.email,
    });
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { rules: getPresetRules('review') },
    });
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });

    const { authUserId } = await newcomer.signUp();
    await joinDecision({ decisionProfileId, email: newcomer.email });

    expect(
      await loadMemberGrants({ profileId: phase.profileId, authUserId }),
    ).toMatchObject([
      {
        roleCount: 0,
        permissions: { decisions: permission.READ | decisionPermission.VOTE },
      },
    ]);
  });

  it('records the survey of an invitee with what they may do and no role, and of a member with their role', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      decisionProfileId,
      createAccount,
      createMemberEmail,
    } = await setupInviteePhase(task, onTestFinished, 'voting');
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    await joinDecision({ decisionProfileId, email: account.email });
    const memberEmail = await createMemberEmail();
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });

    for (const [index, email] of [account.email, memberEmail].entries()) {
      const caller = await createAuthenticatedCaller(email);
      await caller.decision.submitProcessSurveyResponse({
        processInstanceId: phase.processInstanceId,
        internalData: {
          wasAdmin: false,
          npsScore: index,
          completedAt: '2026-05-20T12:00:00.000Z',
        },
        locale: 'en',
      });
    }

    const responses = await db.query.decisionProcessSurveyResponses.findMany({
      where: { processInstanceId: phase.processInstanceId },
      columns: { internalData: true },
    });
    const internalData = responses.map((response) => response.internalData);

    // The invitee holds grants only: read on the decision, and the vote of
    // the current phase. Neither is a role.
    expect(internalData).toContainEqual(
      expect.objectContaining({
        npsScore: 0,
        _meta: expect.objectContaining({
          roles: [],
          capabilities: expect.objectContaining({
            read: true,
            vote: true,
            submitProposals: false,
          }),
        }),
      }),
    );
    expect(internalData).toContainEqual(
      expect.objectContaining({
        npsScore: 1,
        _meta: expect.objectContaining({
          roles: [{ id: expect.any(String), name: 'Member' }],
          capabilities: expect.objectContaining({ read: true, vote: true }),
        }),
      }),
    );
  });

  it(
    'gives a member only read and the phase actions from a row on the current phase, whatever bits it carries',
    { timeout: 120_000 },
    async ({ task, onTestFinished }) => {
      const { phase, adminCaller, decisionProfileId, createAccount } =
        await setupInviteePhase(task, onTestFinished, 'voting');
      const account = await createAccount();
      await adminCaller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: account.email,
      });
      await joinDecision({ decisionProfileId, email: account.email });
      const [phaseRow] = await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      });
      if (!phaseRow) {
        throw new Error('Expected a row on the phase');
      }
      const zones = await db.query.accessZones.findMany({
        where: { name: { in: ['profile', 'decisions'] } },
        columns: { id: true, name: true },
      });
      // Written past every service: no write path stores these bits on a phase.
      const writePhaseRow = async (bits: Record<string, number>) => {
        await db
          .delete(profileUserPermissionsOnAccessZones)
          .where(
            eq(
              profileUserPermissionsOnAccessZones.profileUserId,
              phaseRow.profileUserId,
            ),
          );
        const rows = zones.flatMap((zone) => {
          const zoneBits = bits[zone.name] ?? 0;
          return zoneBits === 0
            ? []
            : [
                {
                  profileUserId: phaseRow.profileUserId,
                  accessZoneId: zone.id,
                  permission: zoneBits,
                },
              ];
        });
        if (rows.length > 0) {
          await db.insert(profileUserPermissionsOnAccessZones).values(rows);
        }
      };

      const phaseActions =
        decisionPermission.REVIEW |
        decisionPermission.SUBMIT_PROPOSALS |
        decisionPermission.DEVELOP_PROPOSALS |
        decisionPermission.VOTE;
      const DECISION_BITS = [
        permission.DELETE,
        permission.UPDATE,
        permission.READ,
        permission.CREATE,
        permission.ADMIN,
        ...Object.values(decisionPermission),
      ];
      const anyBits = fc.integer({ min: 0, max: 0x7fffffff });
      // Weighted so the admin bit is on the row in most runs.
      const zoneBits = fc.oneof(
        {
          weight: 2,
          arbitrary: fc.constantFrom(
            permission.ADMIN,
            permission.ADMIN | permission.READ,
            permission.ADMIN |
              permission.CREATE |
              permission.READ |
              permission.UPDATE |
              permission.DELETE,
            0x7fffffff,
          ),
        },
        {
          weight: 2,
          arbitrary: anyBits.map((bits) => bits | permission.ADMIN),
        },
        { weight: 3, arbitrary: anyBits },
        {
          weight: 1,
          arbitrary: fc.constantFrom(
            0,
            permission.READ,
            phaseActions,
            permission.READ | decisionPermission.VOTE,
          ),
        },
      );

      await fc.assert(
        fc.asyncProperty(
          fc.record({ profile: zoneBits, decisions: zoneBits }),
          async (bits) => {
            await writePhaseRow(bits);

            const roles = await getProfileAccessRoles({
              user: { id: account.authUserId },
              profileId: decisionProfileId,
            });
            const held = collapseRoles(roles);
            // Read on both zones is what the person holds on the decision itself.
            expect(held['profile']).toBe(permission.READ);
            expect(held['decisions']).toBe(
              permission.READ | (bits.decisions & phaseActions),
            );

            // The list of holders answers as the assert does, bit by bit.
            await Promise.all(
              DECISION_BITS.map(async (bit) => {
                const holders = await getProfileIdsWithDecisionPermission({
                  decisionProfileId,
                  permission: bit,
                });
                expect(holders.includes(account.userProfileId)).toBe(
                  checkPermission({ decisions: bit }, roles),
                );
              }),
            );
          },
        ),
        // Each run costs dozens of queries.
        { numRuns: 25 },
      );
    },
  );
});
