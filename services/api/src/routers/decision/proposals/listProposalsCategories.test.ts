import { describe, expect, it } from 'vitest';

import { seedCategorisedProposals } from '../../../test/helpers/categorisedProposalsTestUtils';

const idsOf = (items: { id: string }[]) => items.map((item) => item.id).sort();

describe.concurrent('proposal lists: several categories', () => {
  it('listProposals keeps proposals in any of the categories, once each', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCategorisedProposals({ task, onTestFinished });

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
      await seedCategorisedProposals({ task, onTestFinished });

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
    const { caller, processInstanceId, categories } =
      await seedCategorisedProposals({ task, onTestFinished });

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
    const { caller, processInstanceId } = await seedCategorisedProposals({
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
      await seedCategorisedProposals({ task, onTestFinished });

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
    const { caller, processInstanceId } = await seedCategorisedProposals({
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
