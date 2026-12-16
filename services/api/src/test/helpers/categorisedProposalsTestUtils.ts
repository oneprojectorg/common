import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProposalStatus, proposalCategories } from '@op/db/schema';

import { createAuthenticatedCaller } from '../supabase-utils';
import { seedProposalTaxonomy } from './categoryTestUtils';

/**
 * Four submitted proposals: one in Parks, one in Streets, one in both, one in
 * neither. Safety is a category no proposal is in.
 */
export async function seedCategorisedProposals({
  task,
  onTestFinished,
}: {
  task: { id: string };
  onTestFinished: (fn: () => void | Promise<void>) => void;
}) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const processInstanceId = setup.instance.instance.id;
  const createSubmitted = (title: string) =>
    testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId,
      proposalData: { title: `${title} ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

  const [parks, streets, both, uncategorised, caller, terms] =
    await Promise.all([
      createSubmitted('Parks'),
      createSubmitted('Streets'),
      createSubmitted('Both'),
      createSubmitted('Uncategorised'),
      createAuthenticatedCaller(setup.userEmail),
      seedProposalTaxonomy(
        ['Parks', 'Streets', 'Safety'].map((label) => `${label} ${task.id}`),
        onTestFinished,
      ),
    ]);
  const [parksId, streetsId, safetyId] = terms.map((term) => term.id);
  if (!parksId || !streetsId || !safetyId) {
    throw new Error('Category terms were not seeded');
  }

  await db.insert(proposalCategories).values([
    { proposalId: parks.id, taxonomyTermId: parksId },
    { proposalId: streets.id, taxonomyTermId: streetsId },
    { proposalId: both.id, taxonomyTermId: parksId },
    { proposalId: both.id, taxonomyTermId: streetsId },
  ]);

  return {
    caller,
    processInstanceId,
    proposals: { parks, streets, both, uncategorised },
    categories: { parksId, streetsId, safetyId },
  };
}
