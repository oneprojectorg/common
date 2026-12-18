import { addProfileRelationship, setProcessVisibility } from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { ProfileRelationshipType, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { createAuthenticatedCaller } from '../../test/supabase-utils';

async function createAnonymousLiker(testData: TestDecisionsDataManager) {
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
  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: instance.id,
    proposalData: { title: 'A liked proposal' },
    status: ProposalStatus.SUBMITTED,
  });
  await setAnonymousParticipation(instance.id);
  await setProcessVisibility({
    input: { processInstanceId: instance.id, isAnonymous: true },
    user: member.user,
  });
  await addProfileRelationship({
    targetProfileId: proposal.profileId,
    relationshipType: ProfileRelationshipType.LIKES,
    authUserId: member.authUserId,
  });

  return { setup, member, proposal };
}

describe.concurrent('profile.getRelationships for an anonymous participant', () => {
  it('shows an anonymous liker of a proposal without their identity', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, member, proposal } = await createAnonymousLiker(testData);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.profile.getRelationships({
      targetProfileId: proposal.profileId,
      types: [ProfileRelationshipType.LIKES],
    });

    expect(result.likes).toHaveLength(1);
    expect(result.likes?.[0]?.sourceProfile).toMatchObject({
      name: '',
      slug: '',
      avatarImage: null,
    });
    expect(JSON.stringify(result)).not.toContain(member.profileId);
  });

  it('leaves an anonymous like out of what another reader sees the person like', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, member, proposal } = await createAnonymousLiker(testData);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.profile.getRelationships({
      sourceProfileId: member.profileId,
      types: [ProfileRelationshipType.LIKES],
    });

    expect(JSON.stringify(result)).not.toContain(proposal.profileId);
  });

  it('keeps the participant’s own like visible to them', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { member, proposal } = await createAnonymousLiker(testData);
    const caller = await createAuthenticatedCaller(member.email);

    const result = await caller.profile.getRelationships({
      sourceProfileId: member.profileId,
      targetProfileId: proposal.profileId,
      types: [ProfileRelationshipType.LIKES],
    });

    expect(result.likes?.[0]?.sourceProfile?.id).toBe(member.profileId);
  });

  it('shows nothing about a proposal in a process the reader cannot read', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { proposal } = await createAnonymousLiker(testData);
    const userData = new TestProfileUserDataManager(task.id, onTestFinished);
    const outsider = await userData.createStandaloneUser();
    const caller = await createAuthenticatedCaller(outsider.email);

    const result = await caller.profile.getRelationships({
      targetProfileId: proposal.profileId,
      types: [ProfileRelationshipType.LIKES],
    });

    expect(result.likes ?? []).toEqual([]);
  });
});
