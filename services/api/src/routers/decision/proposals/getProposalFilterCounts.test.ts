import { RejectionReason } from '@op/common/client';
import { describe, expect, it } from 'vitest';

import { seedCategorisedProposals } from '../../../test/helpers/categorisedProposalsTestUtils';

const sortByCategory = (rows: { categoryId: string; count: number }[]) =>
  [...rows].sort((a, b) => a.categoryId.localeCompare(b.categoryId));

describe.concurrent('decision.getProposalFilterCounts', () => {
  it('counts every option when no filter is on', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, categories } =
      await seedCategorisedProposals({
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
    const { caller, processInstanceId, categories } =
      await seedCategorisedProposals({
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
      await seedCategorisedProposals({ task, onTestFinished });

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
      await seedCategorisedProposals({ task, onTestFinished });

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
    const { caller, processInstanceId, categories } =
      await seedCategorisedProposals({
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
