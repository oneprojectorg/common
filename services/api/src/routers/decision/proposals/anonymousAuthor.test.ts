import { setProcessVisibility, updateUserCurrentProfile } from '@op/common';
import {
  TestDecisionsDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProposalStatus, profileUsers } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { createAuthenticatedCaller } from '../../../test/supabase-utils';

async function createAnonymousAuthor(testData: TestDecisionsDataManager) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instance = setup.instance.instance;
  if (!instance.profileId) {
    throw new Error('Test setup created an instance without a profile');
  }
  const member = await testData.createMemberUser({
    organization: { id: setup.organization.id },
    instanceProfileIds: [instance.profileId],
  });
  await setAnonymousParticipation(instance.id);
  const visibility = await setProcessVisibility({
    input: { processInstanceId: instance.id, isAnonymous: true },
    user: member.user,
  });
  const proposal = await testData.createProposal({
    userEmail: member.email,
    processInstanceId: instance.id,
    proposalData: { title: 'An anonymous proposal' },
    status: ProposalStatus.SUBMITTED,
  });

  return { setup, instance, member, visibility, proposal };
}

describe.concurrent('proposal reads for an anonymous author', () => {
  it('hides the author’s real profile id from other readers', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, member, visibility, proposal } =
      await createAnonymousAuthor(testData);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const list = await caller.decision.listProposals({
      processInstanceId: instance.id,
    });
    const listed = list.items.find((item) => item.id === proposal.id);
    const single = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(listed?.submittedBy).toMatchObject({
      participantNumber: visibility.participantNumber,
    });
    expect(listed?.submittedBy?.id).not.toBe(member.profileId);
    expect(single.submittedBy?.id).not.toBe(member.profileId);
    expect(JSON.stringify(list)).not.toContain(member.profileId);
    expect(JSON.stringify(single)).not.toContain(member.profileId);
  });

  it('keeps the real profile id for the author', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance, member, proposal } =
      await createAnonymousAuthor(testData);
    const caller = await createAuthenticatedCaller(member.email);

    const single = await caller.decision.getProposal({
      profileId: proposal.profileId,
    });

    expect(single.submittedBy?.id).toBe(member.profileId);
    expect(
      (
        await caller.decision.listProposals({ processInstanceId: instance.id })
      ).items.find((item) => item.id === proposal.id)?.submittedBy?.id,
    ).toBe(member.profileId);
  });

  it('refuses to filter proposals by another person’s profile id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, member } = await createAnonymousAuthor(testData);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.listProposals({
        processInstanceId: instance.id,
        submittedByProfileId: member.profileId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      caller.decision.listAllProposals({
        processInstanceId: instance.id,
        submittedByProfileId: member.profileId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('keeps an organization author named while one of its members is anonymous', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance, member } = await createAnonymousAuthor(testData);
    await db.insert(profileUsers).values({
      authUserId: member.authUserId,
      profileId: setup.organization.profileId,
      email: member.email,
      name: 'Anonymous organization member',
    });
    await updateUserCurrentProfile({
      authUserId: setup.user.id,
      profileId: setup.organization.profileId,
    });
    const orgProposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.id,
      proposalData: { title: 'Submitted by the organization' },
      status: ProposalStatus.SUBMITTED,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const list = await caller.decision.listProposals({
      processInstanceId: instance.id,
    });
    const author = list.items.find(
      (item) => item.id === orgProposal.id,
    )?.submittedBy;

    expect(author).toMatchObject({
      id: setup.organization.profileId,
      participantNumber: null,
    });
    expect(author?.name).not.toBe('');
  });
});
