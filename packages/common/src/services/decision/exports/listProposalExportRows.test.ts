import {
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { ProposalReviewState } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import type { RubricTemplateSchema } from '../types';
import type { ProposalForExport } from './generateProposalsCsv';
import { listProposalExportRows } from './listProposalExportRows';

const rubric: RubricTemplateSchema = {
  type: 'object',
  properties: {
    topic: {
      type: 'array',
      title: 'Topic',
      'x-format': 'dropdown',
      items: {
        type: 'string',
        oneOf: [
          { const: 'topic-parks', title: 'Parks' },
          { const: 'topic-roads', title: 'Roads' },
        ],
      },
    },
  },
};

/** The op reads only the id of a listed proposal; the rest is filler. */
const toProposalForExport = ({
  id,
  processInstanceId,
  profileId,
}: {
  id: string;
  processInstanceId: string;
  profileId: string;
}): ProposalForExport => ({
  id,
  processInstanceId,
  profileId,
  proposalData: { category: [], attachmentIds: [] },
  profile: { name: 'Proposal' },
});

describe.concurrent('listProposalExportRows', () => {
  const createDevelopedProposal = async ({
    task,
    onTestFinished,
  }: {
    task: { id: string };
    onTestFinished: (fn: () => void | Promise<void>) => void;
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();
    const instanceId = context.instance.instance.id;
    await testData.setPhaseRubricTemplate(instanceId, 'review', rubric);

    const createWithReview = async ({
      topic,
      state,
    }: {
      topic: string;
      state: ProposalReviewState;
    }) => {
      const { assignment, proposal } = await testData.createReviewAssignment({
        context,
        phaseId: 'review',
      });
      await createProposalReview({
        assignmentId: assignment.id,
        state,
        reviewData: { answers: { topic: [topic] }, rationales: {} },
      });
      return proposal;
    };

    const reviewedSource = await createWithReview({
      topic: 'topic-parks',
      state: ProposalReviewState.SUBMITTED,
    });
    const unreviewedSource = await createWithReview({
      topic: 'topic-parks',
      state: ProposalReviewState.DRAFT,
    });
    const developed = await createWithReview({
      topic: 'topic-roads',
      state: ProposalReviewState.SUBMITTED,
    });

    // Inserted out of edge order, so the test fails if nothing sorts.
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: unreviewedSource.id,
      targetProposalId: developed.id,
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: reviewedSource.id,
      targetProposalId: developed.id,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    return { instanceId, developed, reviewedSource, unreviewedSource };
  };

  it('keeps the own reviews of a developed proposal apart from the reviews of each source', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, developed, reviewedSource, unreviewedSource } =
      await createDevelopedProposal({ task, onTestFinished });

    const { rows, reviewPhases } = await listProposalExportRows({
      processInstanceId: instanceId,
      proposals: [toProposalForExport(developed)],
    });

    expect(
      reviewPhases.map(({ phaseId, fieldKeys }) => ({ phaseId, fieldKeys })),
    ).toEqual([{ phaseId: 'review', fieldKeys: ['topic'] }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.proposal.id).toBe(developed.id);
    expect(rows[0]?.reviews).toEqual([
      { phaseId: 'review', answers: { topic: ['topic-roads'] } },
    ]);
    expect(rows[0]?.hasSubmittedReview).toBe(true);
    expect(rows[0]?.sources).toEqual([
      {
        id: reviewedSource.id,
        shortCode: expect.any(Number),
        profileId: reviewedSource.profileId,
        reviews: [{ phaseId: 'review', answers: { topic: ['topic-parks'] } }],
        hasSubmittedReview: true,
      },
      {
        id: unreviewedSource.id,
        shortCode: expect.any(Number),
        profileId: unreviewedSource.profileId,
        reviews: [],
        hasSubmittedReview: false,
      },
    ]);
  });

  it('reads no review answers for an empty selection, but still marks which proposals have a submitted review', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, developed, reviewedSource, unreviewedSource } =
      await createDevelopedProposal({ task, onTestFinished });

    const { rows, reviewPhases } = await listProposalExportRows({
      processInstanceId: instanceId,
      proposals: [toProposalForExport(developed)],
      reviewFields: [],
    });

    expect(reviewPhases).toEqual([]);
    expect(rows[0]?.reviews).toEqual([]);
    expect(rows[0]?.hasSubmittedReview).toBe(true);
    expect(
      rows[0]?.sources.map(({ id, reviews, hasSubmittedReview }) => ({
        id,
        reviews,
        hasSubmittedReview,
      })),
    ).toEqual([
      { id: reviewedSource.id, reviews: [], hasSubmittedReview: true },
      { id: unreviewedSource.id, reviews: [], hasSubmittedReview: false },
    ]);
  });
});
