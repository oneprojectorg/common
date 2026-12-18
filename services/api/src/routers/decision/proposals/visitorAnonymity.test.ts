import { getProposal } from '@op/common';
import {
  TestDecisionsDataManager,
  setAnonymousParticipation,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  createIsolatedTestClient,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createVisitorCaller(testData: TestDecisionsDataManager) {
  const client = createIsolatedTestClient();
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.session || !data.user) {
    throw new Error(
      `Visitor sign-in failed: ${error?.message ?? 'no session'}`,
    );
  }
  testData.trackAuthUserForCleanup(data.user.id);
  const userRecord = await db.query.users.findFirst({
    where: { authUserId: data.user.id },
    columns: { profileId: true },
  });
  if (!userRecord?.profileId) {
    throw new Error('Visitor sign-in created no profile');
  }
  testData.trackProfileForCleanup(userRecord.profileId);
  return {
    caller: createCaller(await createTestContextWithSession(data.session)),
    authUserId: data.user.id,
    profileId: userRecord.profileId,
  };
}

async function draftAsVisitor(
  testData: TestDecisionsDataManager,
  { allowAnonymity }: { allowAnonymity: boolean },
) {
  const setup = await testData.createDecisionSetup({ instanceCount: 1 });
  const instance = setup.instance.instance;
  await testData.makeDecisionPublic(setup.instance.profileId);
  if (allowAnonymity) {
    await setAnonymousParticipation(instance.id);
  }

  const { caller: visitor } = await createVisitorCaller(testData);
  const draft = await visitor.decision.createProposal({
    processInstanceId: instance.id,
    proposalData: { title: 'A visitor draft' },
  });
  testData.trackProfileForCleanup(draft.profileId);

  return visitor.decision.getMyProcessVisibility({
    processInstanceId: instance.id,
  });
}

describe.concurrent('a visitor who drafts a proposal', () => {
  it('is anonymous in a process that allows it, before they claim an account', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const visibility = await draftAsVisitor(testData, { allowAnonymity: true });

    expect(visibility).toEqual({
      isAnonymous: true,
      participantNumber: expect.any(Number),
    });
  });

  it('keeps their name in a process that does not allow anonymity', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const visibility = await draftAsVisitor(testData, {
      allowAnonymity: false,
    });

    expect(visibility).toEqual({ isAnonymous: false, participantNumber: null });
  });

  it('shows their participant name before they claim an account and their name after, in a process that does not allow anonymity', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });
    await testData.makeDecisionPublic(setup.instance.profileId);
    const visitor = await createVisitorCaller(testData);
    const draft = await visitor.caller.decision.createProposal({
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'A visitor draft' },
    });
    testData.trackProfileForCleanup(draft.profileId);
    await visitor.caller.decision.submitProposal({ proposalId: draft.id });

    const beforeClaim = await getProposal({
      profileId: draft.profileId,
      user: setup.user,
    });
    expect(beforeClaim.submittedBy).toMatchObject({
      id: visitor.profileId,
      name: expect.stringMatching(/^Participant \d+$/),
      slug: '',
      isAnonymous: true,
      participantNumber: null,
    });

    const { error } = await supabaseTestAdminClient.auth.admin.updateUserById(
      visitor.authUserId,
      {
        email: `visitor-${visitor.authUserId}@oneproject.test`,
        email_confirm: true,
      },
    );
    expect(error).toBeNull();
    const visitorProfile = await db.query.profiles.findFirst({
      where: { id: visitor.profileId },
      columns: { name: true },
    });

    const afterClaim = await getProposal({
      profileId: draft.profileId,
      user: setup.user,
    });
    expect(afterClaim.submittedBy).toMatchObject({
      id: visitor.profileId,
      name: visitorProfile?.name,
      isAnonymous: false,
      participantNumber: null,
    });
  });
});
