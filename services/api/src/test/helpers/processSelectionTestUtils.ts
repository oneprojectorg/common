import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProposalStatus,
  decisionProcessResultSelections,
  decisionProcessResults,
  processInstances,
} from '@op/db/schema';

import { createAuthenticatedCaller } from '../supabase-utils';

type TestContext = {
  task: { id: string };
  onTestFinished: (fn: () => Promise<void> | void) => void;
};

/**
 * A process run by the setup user's organization, or by the setup user as a
 * person, with `selectedCount` proposals in its latest successful result and
 * one proposal outside it. The setup user is an Admin of the organization.
 */
export const createProcessWithSelection = async (
  { task, onTestFinished }: TestContext,
  {
    selectedCount = 1,
    runBy = 'organization',
  }: { selectedCount?: number; runBy?: 'organization' | 'individual' } = {},
) => {
  const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
  const projects = new TestProjectsDataManager(task.id, onTestFinished);
  const setup = await decisions.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const { instance } = setup;
  const person = await db.query.users.findFirst({
    where: { authUserId: setup.user.id },
    columns: { profileId: true },
  });

  if (!person?.profileId) {
    throw new Error('The setup user has no profile');
  }

  await db
    .update(processInstances)
    .set(
      runBy === 'organization'
        ? { stewardProfileId: setup.organization.profileId }
        : { stewardProfileId: null, ownerProfileId: person.profileId },
    )
    .where(eq(processInstances.id, instance.instance.id));

  const createProposal = (title: string) =>
    decisions.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title,
        location: { lat: 39.96, lng: -83, address: 'Main Street' },
      },
      status: ProposalStatus.SUBMITTED,
    });

  const selected = await Promise.all(
    Array.from({ length: selectedCount }, (_, index) =>
      createProposal(`Selected ${index} ${task.id}`),
    ),
  );
  const notSelected = await createProposal(`Not selected ${task.id}`);

  const [result] = await db
    .insert(decisionProcessResults)
    .values({
      processInstanceId: instance.instance.id,
      success: true,
      selectedCount,
      voterCount: 1,
    })
    .returning();

  if (!result) {
    throw new Error('Failed to insert a result');
  }

  await db.insert(decisionProcessResultSelections).values(
    selected.map((proposal, index) => ({
      processResultId: result.id,
      proposalId: proposal.id,
      selectionRank: index + 1,
    })),
  );

  const caller = await createAuthenticatedCaller(setup.userEmail);

  return {
    decisions,
    projects,
    setup,
    instanceId: instance.instance.id,
    instanceProfileId: instance.profileId,
    selected,
    notSelected,
    caller,
    personProfileId: person.profileId,
  };
};
