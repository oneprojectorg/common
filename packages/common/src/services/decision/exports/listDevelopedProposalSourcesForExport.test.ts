import { TestReviewsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import { listDevelopedProposalSourcesForExport } from './listDevelopedProposalSourcesForExport';

describe.concurrent('listDevelopedProposalSourcesForExport', () => {
  it('gives a developed proposal its live sources oldest edge first', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();

    const createSource = async () => {
      const source = await testData.createReviewAssignment({
        context,
        phaseId: 'review',
      });
      return source.proposal;
    };

    const firstSource = await createSource();
    const secondSource = await createSource();
    const unlinkedSource = await createSource();
    const { proposal: developed } = await testData.createReviewAssignment({
      context,
      phaseId: 'review',
    });
    const { proposal: withoutSources } = await testData.createReviewAssignment({
      context,
      phaseId: 'review',
    });

    // Inserted out of edge order, so the test fails if nothing sorts.
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: secondSource.id,
      targetProposalId: developed.id,
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: firstSource.id,
      targetProposalId: developed.id,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: unlinkedSource.id,
      targetProposalId: developed.id,
      createdAt: '2025-12-31T00:00:00.000Z',
      deletedAt: '2026-01-03T00:00:00.000Z',
    });

    const sourcesByProposalId = await listDevelopedProposalSourcesForExport({
      processInstanceId: context.instance.instance.id,
      proposalIds: [developed.id, withoutSources.id],
    });

    expect(
      sourcesByProposalId
        .get(developed.id)
        ?.map(({ id, profileId }) => ({ id, profileId })),
    ).toEqual([
      { id: firstSource.id, profileId: firstSource.profileId },
      { id: secondSource.id, profileId: secondSource.profileId },
    ]);
    expect(sourcesByProposalId.has(withoutSources.id)).toBe(false);
  });
});
