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
import type { OnTestFinished } from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

/** A draft decision whose current and only phase is an invite-only voting phase. */
const setupInviteOnlyVotingPhase = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const setup = await setupInviteePhase(task, onTestFinished, 'voting');
  await setup.adminCaller.decision.updatePhase({
    phaseId: setup.phase.id,
    data: { inviteOnly: true },
  });
  return setup;
};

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

describe.concurrent('access in an invite-only phase', () => {
  it('lets an invitee who accepted the decision invite do the action of the current phase', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteOnlyVotingPhase(task, onTestFinished);
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const invitee = { decisionProfileId, authUserId: account.authUserId };

    // Not a member of the decision until the invite is accepted.
    expect(
      await holdsOnDecision({ ...invitee, bit: decisionPermission.VOTE }),
    ).toBe(false);

    const [invite] = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    if (!invite) {
      throw new Error('Expected a pending decision invite');
    }
    const inviteeCaller = await createAuthenticatedCaller(account.email);
    await inviteeCaller.profile.acceptInvite({ inviteId: invite.id });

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

  it('takes the action of the phase from a member who is not invited, and nothing else', async ({
    task,
    onTestFinished,
  }) => {
    const { decisionProfileId, createMemberEmail } =
      await setupInviteOnlyVotingPhase(task, onTestFinished);
    const member = {
      decisionProfileId,
      authUserId: await loadAuthUserId(await createMemberEmail()),
    };

    expect(
      await holdsOnDecision({ ...member, bit: decisionPermission.VOTE }),
    ).toBe(false);
    expect(
      await holdsOnDecision({
        ...member,
        bit: decisionPermission.SUBMIT_PROPOSALS,
      }),
    ).toBe(true);
    expect(await holdsOnDecision({ ...member, bit: permission.READ })).toBe(
      true,
    );
  });

  it('keeps every permission of an admin of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { decisionProfileId, adminEmail } = await setupInviteOnlyVotingPhase(
      task,
      onTestFinished,
    );

    expect(
      await holdsOnDecision({
        decisionProfileId,
        authUserId: await loadAuthUserId(adminEmail),
        bit: decisionPermission.VOTE,
      }),
    ).toBe(true);
  });

  it('changes nothing while the current phase is open to anyone', async ({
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
    const [invite] = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    if (!invite) {
      throw new Error('Expected a pending decision invite');
    }
    const inviteeCaller = await createAuthenticatedCaller(account.email);
    await inviteeCaller.profile.acceptInvite({ inviteId: invite.id });
    const memberAuthUserId = await loadAuthUserId(await createMemberEmail());

    // The invite list is in effect only while the phase is invite-only.
    expect(
      await holdsOnDecision({
        decisionProfileId,
        authUserId: account.authUserId,
        bit: decisionPermission.VOTE,
      }),
    ).toBe(false);
    expect(
      await holdsOnDecision({
        decisionProfileId,
        authUserId: memberAuthUserId,
        bit: decisionPermission.VOTE,
      }),
    ).toBe(true);
  });

  it('grants and removes nothing for an invite-only phase that is not the current one', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      decisionProfileId,
      trackProfileForCleanup,
      createAccount,
      createMemberEmail,
    } = await setupInviteePhase(task, onTestFinished, 'submissions');
    const laterPhase = await adminCaller.decision.createPhase({
      instanceId: phase.processInstanceId,
      name: 'Vote',
      sortOrder: 1,
      data: { rules: getPresetRules('voting') },
    });
    trackProfileForCleanup(laterPhase.profileId);
    await adminCaller.decision.updatePhase({
      phaseId: laterPhase.id,
      data: { inviteOnly: true },
    });
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: laterPhase.id,
      email: account.email,
    });
    const [invite] = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    if (!invite) {
      throw new Error('Expected a pending decision invite');
    }
    const inviteeCaller = await createAuthenticatedCaller(account.email);
    await inviteeCaller.profile.acceptInvite({ inviteId: invite.id });
    const memberAuthUserId = await loadAuthUserId(await createMemberEmail());

    expect(
      await holdsOnDecision({
        decisionProfileId,
        authUserId: account.authUserId,
        bit: decisionPermission.VOTE,
      }),
    ).toBe(false);
    expect(
      await holdsOnDecision({
        decisionProfileId,
        authUserId: memberAuthUserId,
        bit: decisionPermission.VOTE,
      }),
    ).toBe(true);
  });

  it('counts the invitees who joined, and not the other members, as eligible voters', async ({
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
    const openCount = await loadEligibleCount();

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: true },
    });
    // The member who is not invited no longer counts.
    expect(await loadEligibleCount()).toBe(openCount - 1);

    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    // Invited, but not yet a member of the decision.
    expect(await loadEligibleCount()).toBe(openCount - 1);

    const [invite] = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    if (!invite) {
      throw new Error('Expected a pending decision invite');
    }
    const inviteeCaller = await createAuthenticatedCaller(account.email);
    await inviteeCaller.profile.acceptInvite({ inviteId: invite.id });

    expect(await loadEligibleCount()).toBe(openCount);
  });

  it('rewrites what the invitees hold when the rules of the phase name another action', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createAccount } =
      await setupInviteOnlyVotingPhase(task, onTestFinished);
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
