import { decisionPermission } from '@op/common';
import { getPresetRules } from '@op/common/client';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import {
  createJoinedInvitee,
  createJoinedOffList,
  loadMemberGrants,
  loadPendingDecisionInvite,
  readCachedProfileAccess,
  seedCachedProfileAccess,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import type { OnTestFinished } from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;
const REFUSED = { cause: { name: 'UnauthorizedError' } };

/**
 * A published decision on a voting phase, with one proposal on the ballot and
 * a results phase after it.
 */
const setupVotingDecision = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const setup = await setupInviteePhase(task, onTestFinished, 'voting');
  const { phase, adminCaller, adminEmail, decisionProfileId } = setup;
  const instanceId = phase.processInstanceId;

  // Proposals are open only long enough to put one on the ballot.
  await adminCaller.decision.updatePhase({
    phaseId: phase.id,
    data: {
      rules: { ...getPresetRules('voting'), proposals: { submit: true } },
    },
  });
  const proposal = await new TestDecisionsDataManager(
    task.id,
    onTestFinished,
  ).createProposal({
    userEmail: adminEmail,
    processInstanceId: instanceId,
    proposalData: { title: 'On the ballot' },
    status: ProposalStatus.SUBMITTED,
  });
  await adminCaller.decision.updatePhase({
    phaseId: phase.id,
    data: { rules: getPresetRules('voting') },
  });
  await setup.addPhase('results');
  await adminCaller.decision.updateDecisionInstance({
    instanceId,
    status: ProcessStatus.PUBLISHED,
  });

  const decision = await db.query.profiles.findFirst({
    where: { id: decisionProfileId },
    columns: { slug: true },
  });
  if (!decision) {
    throw new Error('Fixture decision has no profile');
  }

  return {
    setup,
    instanceId,
    slug: decision.slug,
    proposalId: proposal.id,
    vote: (caller: Caller) =>
      caller.decision.submitVote({
        processInstanceId: instanceId,
        selectedProposalIds: [proposal.id],
      }),
  };
};

/** What the decision page reads to offer the vote, then the vote itself. */
const expectMayVote = async ({
  caller,
  decision: { slug, instanceId, proposalId, vote },
}: {
  caller: Caller;
  decision: Awaited<ReturnType<typeof setupVotingDecision>>;
}) => {
  const read = await caller.decision.getDecisionBySlug({ slug });
  expect(read.processInstance.access).toMatchObject({
    read: true,
    vote: true,
    admin: false,
  });
  await expect(
    caller.decision.getVotingStatus({ processInstanceId: instanceId }),
  ).resolves.toMatchObject({
    hasVoted: false,
    votingConfiguration: { allowDecisions: true },
  });
  await expect(vote(caller)).resolves.toMatchObject({
    selectedProposalIds: [proposalId],
  });
};

describe.concurrent('gates of a phase, through the real procedures', () => {
  it(
    'lets a joined invitee vote only while the voting phase is current, and never a member off the list',
    { timeout: 60_000 },
    async ({ task, onTestFinished }) => {
      const decision = await setupVotingDecision(task, onTestFinished);
      const { setup, instanceId, proposalId, vote } = decision;
      const voter = await createJoinedInvitee(setup);
      // On the list too, with no vote cast: a refusal later is not a second vote.
      const lateVoter = await createJoinedInvitee(setup);
      const offList = await createJoinedOffList(setup);

      await expect(vote(offList.caller)).rejects.toMatchObject(REFUSED);
      await expect(vote(voter.caller)).resolves.toMatchObject({
        processInstanceId: instanceId,
        selectedProposalIds: [proposalId],
      });
      expect(
        await setup.adminCaller.decision.getVotingProgress({
          processInstanceId: instanceId,
        }),
      ).toMatchObject({ participantsVotedCount: 1 });

      await setup.adminCaller.decision.transitionFromPhase({ instanceId });

      await expect(vote(lateVoter.caller)).rejects.toMatchObject(REFUSED);
      await expect(vote(voter.caller)).rejects.toMatchObject(REFUSED);
      await expect(vote(offList.caller)).rejects.toMatchObject(REFUSED);
      // Nothing was added to the one vote cast while the phase was current.
      expect(
        await db.query.decisionsVoteSubmissions.findMany({
          where: { processInstanceId: instanceId },
          columns: { submittedByProfileId: true },
        }),
      ).toEqual([{ submittedByProfileId: voter.userProfileId }]);
    },
  );

  it(
    'lets a joined invitee propose only while the submissions phase is current, and never a member off the list',
    { timeout: 60_000 },
    async ({ task, onTestFinished }) => {
      const setup = await setupInviteePhase(
        task,
        onTestFinished,
        'submissions',
      );
      const { phase, adminCaller } = setup;
      const instanceId = phase.processInstanceId;
      await setup.addPhase('results');
      await adminCaller.decision.updateDecisionInstance({
        instanceId,
        status: ProcessStatus.PUBLISHED,
      });
      const author = await createJoinedInvitee(setup);
      const offList = await createJoinedOffList(setup);
      const propose = (caller: Caller, title: string) =>
        caller.decision.createProposal({
          processInstanceId: instanceId,
          proposalData: { title },
        });

      await expect(
        propose(offList.caller, 'Off the list'),
      ).rejects.toMatchObject(REFUSED);
      const proposal = await propose(author.caller, 'From the list');
      setup.trackProfileForCleanup(proposal.profileId);
      expect(proposal).toMatchObject({ processInstanceId: instanceId });

      await adminCaller.decision.transitionFromPhase({ instanceId });

      await expect(propose(author.caller, 'Too late')).rejects.toMatchObject(
        REFUSED,
      );
      await expect(propose(offList.caller, 'Still off')).rejects.toMatchObject(
        REFUSED,
      );
      expect(
        await db.query.proposals.findMany({
          where: { processInstanceId: instanceId },
          columns: { id: true },
        }),
      ).toEqual([{ id: proposal.id }]);
    },
  );

  it(
    'lets a member off the list vote while an open voting phase is current, and refuses them once it is invite-only again',
    { timeout: 60_000 },
    async ({ task, onTestFinished }) => {
      const decision = await setupVotingDecision(task, onTestFinished);
      const { setup, instanceId, vote } = decision;
      const voter = await createJoinedOffList(setup);
      // Off the list too, with no vote cast: a refusal later is not a second vote.
      const lateVoter = await createJoinedOffList(setup);
      const setInviteOnly = (inviteOnly: boolean) =>
        setup.adminCaller.decision.updatePhase({
          phaseId: setup.phase.id,
          data: { inviteOnly },
        });

      await expect(vote(voter.caller)).rejects.toMatchObject(REFUSED);

      await setInviteOnly(false);
      await expectMayVote({ caller: voter.caller, decision });

      await setInviteOnly(true);
      await expect(vote(lateVoter.caller)).rejects.toMatchObject(REFUSED);
      expect(
        await db.query.decisionsVoteSubmissions.findMany({
          where: { processInstanceId: instanceId },
          columns: { submittedByProfileId: true },
        }),
      ).toEqual([{ submittedByProfileId: voter.userProfileId }]);
    },
  );

  it('refuses the vote of an invitee who still holds it after the rules of the phase turn voting off', async ({
    task,
    onTestFinished,
  }) => {
    const decision = await setupVotingDecision(task, onTestFinished);
    const { setup, vote } = decision;
    const voter = await createJoinedInvitee(setup);

    await setup.adminCaller.decision.updatePhase({
      phaseId: setup.phase.id,
      data: { rules: getPresetRules('review') },
    });

    expect(
      await loadMemberGrants({
        profileId: setup.phase.profileId,
        authUserId: voter.authUserId,
      }),
    ).toMatchObject([
      { permissions: { decisions: permission.READ | decisionPermission.VOTE } },
    ]);
    await expect(vote(voter.caller)).rejects.toThrow();
  });

  it('offers the vote to a person with no account who was invited to the current voting phase, signed up, looked at the decision and then joined it', async ({
    task,
    onTestFinished,
  }) => {
    const decision = await setupVotingDecision(task, onTestFinished);
    const { setup, slug } = decision;
    const { phase, adminCaller, decisionProfileId } = setup;
    const newcomer = setup.createNewcomer();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: newcomer.email,
    });
    await adminCaller.decision.sendPhaseInvites({ phaseId: phase.id });

    const { authUserId } = await newcomer.signUp();
    const caller = await createAuthenticatedCaller(newcomer.email);
    // A visitor's look at the decision before they join. A refusal is fine.
    await caller.decision.getDecisionBySlug({ slug }).catch(() => undefined);
    // The entries a deployed cache holds for the person from that look.
    const readCachedAccess = (profileId: string, fresh: string) =>
      readCachedProfileAccess({ authUserId, profileId, fresh });
    await seedCachedProfileAccess({
      authUserId,
      profileId: decisionProfileId,
      value: 'stale',
    });
    await seedCachedProfileAccess({
      authUserId,
      profileId: phase.profileId,
      value: 'stale',
    });

    const invite = await loadPendingDecisionInvite({
      decisionProfileId,
      email: newcomer.email,
    });
    await caller.profile.acceptInvite({ inviteId: invite.id });

    expect(await readCachedAccess(decisionProfileId, 'fresh')).not.toBe(
      'stale',
    );
    expect(await readCachedAccess(phase.profileId, 'fresh')).not.toBe('stale');
    await expectMayVote({ caller, decision });
  });

  it('offers the vote to a person with an account who was invited to the current voting phase, looked at the decision and then joined it', async ({
    task,
    onTestFinished,
  }) => {
    const decision = await setupVotingDecision(task, onTestFinished);
    const { setup, slug } = decision;
    const { phase, adminCaller, decisionProfileId } = setup;
    const account = await setup.createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    await adminCaller.decision.sendPhaseInvites({ phaseId: phase.id });

    const caller = await createAuthenticatedCaller(account.email);
    // A refusal is fine.
    await caller.decision.getDecisionBySlug({ slug }).catch(() => undefined);
    const invite = await loadPendingDecisionInvite({
      decisionProfileId,
      email: account.email,
    });
    await caller.profile.acceptInvite({ inviteId: invite.id });

    await expectMayVote({ caller, decision });
  });
});
