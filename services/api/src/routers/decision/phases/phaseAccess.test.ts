import { decisionPermission, getProfileAccessRoles } from '@op/common';
import { getPresetRules } from '@op/common/client';
import { db } from '@op/db/client';
import { checkPermission, permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const loadAuthUserId = async (email: string) => {
  const account = await db.query.users.findFirst({
    where: { email },
    columns: { authUserId: true },
  });
  if (!account) {
    throw new Error('Fixture account not found');
  }
  return account.authUserId;
};

/** Whether the person holds the decisions bit on the decision, as every assert reads it. */
const holdsOnDecision = async ({
  decisionProfileId,
  authUserId,
  bit,
}: {
  decisionProfileId: string;
  authUserId: string;
  bit: number;
}) =>
  checkPermission(
    { decisions: bit },
    await getProfileAccessRoles({
      user: { id: authUserId },
      profileId: decisionProfileId,
    }),
  );

/** Adds the account to the phase and accepts the decision invite that sends. */
const addAndJoin = async ({
  adminCaller,
  phaseId,
  decisionProfileId,
  email,
}: {
  adminCaller: Awaited<ReturnType<typeof setupInviteePhase>>['adminCaller'];
  phaseId: string;
  decisionProfileId: string;
  email: string;
}) => {
  const invitee = await adminCaller.decision.addPhaseInvitee({
    phaseId,
    email,
  });
  const [invite] = await loadPendingDecisionInvites({
    decisionProfileId,
    email,
  });
  if (!invite) {
    throw new Error('Expected a pending decision invite');
  }
  const inviteeCaller = await createAuthenticatedCaller(email);
  await inviteeCaller.profile.acceptInvite({ inviteId: invite.id });
  return invitee;
};

describe.concurrent('access of a phase invitee', () => {
  it('lets an invitee do the action of the current phase once they accepted the decision invite', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    const account = await createAccount();
    const invitee = { decisionProfileId, authUserId: account.authUserId };

    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    // Not a member of the decision until the invite is accepted.
    expect(
      await holdsOnDecision({ ...invitee, bit: decisionPermission.VOTE }),
    ).toBe(false);

    await addAndJoin({
      adminCaller,
      phaseId: phase.id,
      decisionProfileId,
      email: account.email,
    });

    expect(
      await holdsOnDecision({ ...invitee, bit: decisionPermission.VOTE }),
    ).toBe(true);
    expect(await holdsOnDecision({ ...invitee, bit: permission.READ })).toBe(
      true,
    );
    // Only the action of the phase they were invited to.
    expect(
      await holdsOnDecision({
        ...invitee,
        bit: decisionPermission.SUBMIT_PROPOSALS,
      }),
    ).toBe(false);
  });

  it('takes nothing from a member who is not invited, also when the phase is invite-only', async ({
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
    const member = {
      decisionProfileId,
      authUserId: await loadAuthUserId(await createMemberEmail()),
    };
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: true },
    });
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: (await createAccount()).email,
    });

    expect(
      await holdsOnDecision({ ...member, bit: decisionPermission.VOTE }),
    ).toBe(true);
    expect(
      await holdsOnDecision({
        ...member,
        bit: decisionPermission.SUBMIT_PROPOSALS,
      }),
    ).toBe(true);
  });

  it('grants nothing for a phase that is not the current one', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      decisionProfileId,
      trackProfileForCleanup,
      createAccount,
    } = await setupInviteePhase(task, onTestFinished, 'submissions');
    const laterPhase = await adminCaller.decision.createPhase({
      instanceId: phase.processInstanceId,
      name: 'Vote',
      sortOrder: 1,
      data: { rules: getPresetRules('voting') },
    });
    trackProfileForCleanup(laterPhase.profileId);
    const account = await createAccount();
    await addAndJoin({
      adminCaller,
      phaseId: laterPhase.id,
      decisionProfileId,
      email: account.email,
    });

    expect(
      await holdsOnDecision({
        decisionProfileId,
        authUserId: account.authUserId,
        bit: decisionPermission.VOTE,
      }),
    ).toBe(false);
  });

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

    await addAndJoin({
      adminCaller,
      phaseId: phase.id,
      decisionProfileId,
      email: account.email,
    });
    expect(await loadEligibleCount()).toBe(memberCount + 1);

    // Invite-only takes no member off the count.
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: true },
    });
    expect(await loadEligibleCount()).toBe(memberCount + 1);
  });

  it('rewrites what the invitees hold when the rules of the phase name another action', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createAccount } = await setupInviteePhase(
      task,
      onTestFinished,
      'voting',
    );
    const account = await createAccount();
    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { rules: getPresetRules('review') },
    });

    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ).toEqual([
      {
        profileUserId: invitee.profileUserId,
        roleCount: 0,
        permissions: { decisions: permission.READ | decisionPermission.REVIEW },
      },
    ]);
  });
});
