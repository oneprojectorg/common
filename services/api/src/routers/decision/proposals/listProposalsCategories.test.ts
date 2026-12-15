import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProposalStatus,
  proposalCategories,
  taxonomyTerms,
} from '@op/db/schema';
import { inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

async function seedCategoryListing({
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

  const [parks, streets, both, uncategorised, caller] = await Promise.all([
    createSubmitted('Parks'),
    createSubmitted('Streets'),
    createSubmitted('Both'),
    createSubmitted('Uncategorised'),
    createAuthenticatedCaller(setup.userEmail),
  ]);

  const parksId = randomUUID();
  const streetsId = randomUUID();
  const safetyId = randomUUID();
  const termIds = [parksId, streetsId, safetyId];
  await db.insert(taxonomyTerms).values(
    termIds.map((id) => ({
      id,
      termUri: `category-${id}`,
      label: `Category ${id}`,
    })),
  );
  onTestFinished(async () => {
    await db.delete(taxonomyTerms).where(inArray(taxonomyTerms.id, termIds));
  });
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

const idsOf = (items: { id: string }[]) => items.map((item) => item.id).sort();

describe.concurrent('proposal lists: several categories', () => {
  it('listProposals keeps proposals in any of the categories, once each', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCategoryListing({ task, onTestFinished });

    const result = await caller.decision.listProposals({
      processInstanceId,
      categoryIds: [categories.parksId, categories.streetsId],
    });

    expect(idsOf(result.items)).toEqual(
      idsOf([proposals.parks, proposals.streets, proposals.both]),
    );
    expect(result.total).toBe(3);
  });

  it('listProposals merges categoryId with categoryIds', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCategoryListing({ task, onTestFinished });

    const result = await caller.decision.listProposals({
      processInstanceId,
      categoryId: categories.streetsId,
      categoryIds: [categories.safetyId],
    });

    expect(idsOf(result.items)).toEqual(
      idsOf([proposals.streets, proposals.both]),
    );
  });

  it('listProposals returns nothing for categories no proposal is in', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, categories } = await seedCategoryListing(
      { task, onTestFinished },
    );

    const result = await caller.decision.listProposals({
      processInstanceId,
      categoryIds: [categories.safetyId],
    });

    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });

  it('listProposals treats an empty categoryIds as no category filter', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId } = await seedCategoryListing({
      task,
      onTestFinished,
    });

    const result = await caller.decision.listProposals({
      processInstanceId,
      categoryIds: [],
    });

    expect(result.total).toBe(4);
  });

  it('listAllProposals keeps proposals in any of the categories, once each', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCategoryListing({ task, onTestFinished });

    const result = await caller.decision.listAllProposals({
      processInstanceId,
      categoryIds: [categories.parksId, categories.streetsId],
    });

    expect(idsOf(result.items)).toEqual(
      idsOf([proposals.parks, proposals.streets, proposals.both]),
    );
    expect(result.total).toBe(3);
  });

  it('rejects a category id that is not a uuid', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId } = await seedCategoryListing({
      task,
      onTestFinished,
    });

    await expect(
      caller.decision.listProposals({
        processInstanceId,
        categoryIds: ['not-a-uuid'],
      }),
    ).rejects.toThrow();
  });
});
