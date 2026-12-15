import { RejectionReason } from '@op/common/client';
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

async function seedCountsListing({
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
  const termIds = [parksId, streetsId];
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
    categories: { parksId, streetsId },
  };
}

const sortByCategory = (rows: { categoryId: string; count: number }[]) =>
  [...rows].sort((a, b) => a.categoryId.localeCompare(b.categoryId));

describe.concurrent('decision.getProposalFilterCounts', () => {
  it('counts every option when no filter is on', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, categories } = await seedCountsListing({
      task,
      onTestFinished,
    });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
    });

    expect(counts.statuses).toEqual({ all: 4, notAdvanced: 0, liked: 0 });
    expect(sortByCategory(counts.categories)).toEqual(
      sortByCategory([
        { categoryId: categories.parksId, count: 2 },
        { categoryId: categories.streetsId, count: 2 },
      ]),
    );
  });

  it('keeps the category pick out of the category counts but in the status counts', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, categories } = await seedCountsListing({
      task,
      onTestFinished,
    });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      categoryIds: [categories.parksId],
    });

    expect(counts.statuses.all).toBe(2);
    expect(sortByCategory(counts.categories)).toEqual(
      sortByCategory([
        { categoryId: categories.parksId, count: 2 },
        { categoryId: categories.streetsId, count: 2 },
      ]),
    );
  });

  it('keeps the status pick out of the status counts but in the category counts', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCountsListing({ task, onTestFinished });

    await caller.decision.addProposalRelationship({
      targetProfileId: proposals.both.profileId,
      relationshipType: 'likes',
    });
    const me = await caller.account.getMyAccount();
    const myProfileId = me?.currentProfile?.id;
    if (!myProfileId) {
      throw new Error('Expected the caller to have a profile');
    }

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      likedByProfileId: myProfileId,
    });

    expect(counts.statuses).toEqual({ all: 4, notAdvanced: 0, liked: 1 });
    expect(sortByCategory(counts.categories)).toEqual(
      sortByCategory([
        { categoryId: categories.parksId, count: 1 },
        { categoryId: categories.streetsId, count: 1 },
      ]),
    );
  });

  it('counts not-advanced proposals', async ({ task, onTestFinished }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCountsListing({ task, onTestFinished });

    await caller.decision.rejectProposal({
      proposalId: proposals.streets.id,
      reason: RejectionReason.INELIGIBLE,
    });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      notAdvanced: true,
    });

    expect(counts.statuses.notAdvanced).toBe(1);
    expect(counts.categories).toEqual([
      { categoryId: categories.streetsId, count: 1 },
    ]);
  });

  it('applies the search to every count', async ({ task, onTestFinished }) => {
    const { caller, processInstanceId, categories } = await seedCountsListing({
      task,
      onTestFinished,
    });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      search: 'Parks',
    });

    expect(counts.statuses.all).toBe(1);
    expect(counts.categories).toEqual([
      { categoryId: categories.parksId, count: 1 },
    ]);
  });
});
