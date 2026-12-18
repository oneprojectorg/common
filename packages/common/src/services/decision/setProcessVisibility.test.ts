import {
  TestDecisionsDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../utils';
import { getProposal } from './getProposal';
import {
  PARTICIPANT_NUMBER_MAX,
  PARTICIPANT_NUMBER_MIN,
  setProcessVisibility,
} from './setProcessVisibility';

const requireProfileId = (instance: { profileId: string | null }): string => {
  if (!instance.profileId) {
    throw new Error('Test setup created an instance without a profile');
  }
  return instance.profileId;
};

describe.concurrent('setProcessVisibility', () => {
  it('assigns a participant number in range and keeps it on a repeated choice', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    await setAnonymousParticipation(instance.id);

    const first = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });
    const second = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    expect(first.isAnonymous).toBe(true);
    expect(first.participantNumber).toBeGreaterThanOrEqual(
      PARTICIPANT_NUMBER_MIN,
    );
    expect(first.participantNumber).toBeLessThanOrEqual(PARTICIPANT_NUMBER_MAX);
    expect(second).toEqual(first);
  });

  it('gives a new number to a participant who hides their name again and never reissues the old one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    await setAnonymousParticipation(instance.id);

    const anonymous = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });
    const named = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: false },
      user: setup.user,
    });
    const again = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });
    const repeated = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    expect(named).toEqual({ isAnonymous: false, participantNumber: null });
    expect(again.isAnonymous).toBe(true);
    expect(again.participantNumber).not.toBe(anonymous.participantNumber);
    expect(repeated).toEqual(again);

    const rows = await db.query.processPseudonyms.findMany({
      where: { profileId: requireProfileId(instance) },
      columns: { number: true, authUserId: true },
    });
    expect(rows).toContainEqual({
      number: anonymous.participantNumber,
      authUserId: setup.user.id,
    });
  });

  it('writes no membership row for a public reader', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    await setAnonymousParticipation(instance.id);
    const instanceProfileId = requireProfileId(instance);
    await testData.makeDecisionPublic(instanceProfileId);
    const reader = await testData.createMemberUser({
      organization: { id: setup.organization.id },
    });

    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: reader.user,
    });

    const rows = await db.query.profileUsers.findMany({
      where: { profileId: instanceProfileId, authUserId: reader.authUserId },
      columns: { id: true },
    });
    expect(rows).toEqual([]);
  });

  it('refuses the named choice for an unclaimed account', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    await expect(
      setProcessVisibility({
        input: {
          processInstanceId: setup.instance.instance.id,
          isAnonymous: false,
        },
        user: { ...setup.user, is_anonymous: true },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('redacts the proposal author in this process and restores them when named again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    await setAnonymousParticipation(instance.id);
    const author = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [requireProfileId(instance)],
    });
    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.id,
      proposalData: { title: `Visibility ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: author.user,
    });
    const redacted = await getProposal({
      profileId: proposal.profileId,
      user: setup.user,
    });

    expect(redacted.submittedBy).toMatchObject({
      isAnonymous: true,
      participantNumber: visibility.participantNumber,
      name: '',
      slug: '',
      email: null,
      avatarImage: null,
    });

    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: false },
      user: author.user,
    });
    const named = await getProposal({
      profileId: proposal.profileId,
      user: setup.user,
    });

    expect(named.submittedBy.isAnonymous).toBe(false);
    expect(named.submittedBy.participantNumber).toBeNull();
    expect(named.submittedBy.slug).not.toBe('');
  });

  it('refuses the anonymous choice when the process does not allow it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;

    await expect(
      setProcessVisibility({
        input: { processInstanceId: instance.id, isAnonymous: true },
        user: setup.user,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const rows = await db.query.processPseudonyms.findMany({
      where: {
        profileId: requireProfileId(instance),
        authUserId: setup.user.id,
      },
    });
    expect(rows).toEqual([]);
  });

  it('still lets a participant show their name after the admin turns the setting off', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    await setAnonymousParticipation(instance.id);
    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });
    await setAnonymousParticipation(instance.id, false);

    const named = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: false },
      user: setup.user,
    });

    expect(named).toEqual({ isAnonymous: false, participantNumber: null });
  });
});
