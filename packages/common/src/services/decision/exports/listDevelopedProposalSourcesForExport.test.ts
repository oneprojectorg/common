import {
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { ProposalReviewState } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import type { RubricTemplateSchema } from '../types';
import { listDevelopedProposalSourcesForExport } from './listDevelopedProposalSourcesForExport';
import { listReviewAnswersForExport } from './listReviewAnswersForExport';

const rubric: RubricTemplateSchema = {
  type: 'object',
  properties: {
    department: {
      type: 'array',
      title: 'Department',
      'x-format': 'dropdown',
      items: {
        type: 'string',
        oneOf: [
          { const: 'dept-parks', title: 'Parks' },
          { const: 'dept-roads', title: 'Roads' },
          { const: 'dept-library', title: 'Library' },
        ],
      },
    },
  },
};

describe.concurrent('listDevelopedProposalSourcesForExport', () => {
  it('gives a developed proposal its live sources oldest edge first, and the reviews of those sources', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();
    const instanceId = context.instance.instance.id;
    await testData.setPhaseRubricTemplate(instanceId, 'review', rubric);

    const createReviewedSource = async (department: string) => {
      const source = await testData.createReviewAssignment({
        context,
        phaseId: 'review',
      });
      await createProposalReview({
        assignmentId: source.assignment.id,
        state: ProposalReviewState.SUBMITTED,
        reviewData: { answers: { department: [department] }, rationales: {} },
      });
      return source.proposal;
    };

    const firstSource = await createReviewedSource('dept-parks');
    const secondSource = await createReviewedSource('dept-roads');
    const unlinkedSource = await createReviewedSource('dept-library');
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

    const exportedIds = [developed.id, withoutSources.id];
    const sourcesByProposalId = await listDevelopedProposalSourcesForExport({
      processInstanceId: instanceId,
      proposalIds: exportedIds,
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

    const reviewAnswers = await listReviewAnswersForExport({
      processInstanceId: instanceId,
      reviewedProposalIdsByProposalId: new Map(
        exportedIds.map((id) => [
          id,
          [
            id,
            ...(sourcesByProposalId.get(id) ?? []).map((source) => source.id),
          ],
        ]),
      ),
    });

    expect(reviewAnswers.reviewsByProposalId.get(developed.id)).toEqual([
      { phaseId: 'review', answers: { department: ['dept-parks'] } },
      { phaseId: 'review', answers: { department: ['dept-roads'] } },
    ]);
    expect(reviewAnswers.reviewsByProposalId.get(withoutSources.id)).toEqual(
      [],
    );
  });
});
