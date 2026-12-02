import {
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { ProposalReviewState } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { listReviewedProposalIdsForExport } from './listReviewedProposalIdsForExport';

describe.concurrent('listReviewedProposalIdsForExport', () => {
  it('returns only the listed proposals with a submitted review', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();

    const submitted = await testData.createReviewAssignment({ context });
    await createProposalReview({
      assignmentId: submitted.assignment.id,
      state: ProposalReviewState.SUBMITTED,
      reviewData: { answers: {}, rationales: {} },
    });
    const draft = await testData.createReviewAssignment({ context });
    await createProposalReview({
      assignmentId: draft.assignment.id,
      state: ProposalReviewState.DRAFT,
      reviewData: { answers: {}, rationales: {} },
    });
    const unstarted = await testData.createReviewAssignment({ context });
    const unlisted = await testData.createReviewAssignment({ context });
    await createProposalReview({
      assignmentId: unlisted.assignment.id,
      state: ProposalReviewState.SUBMITTED,
      reviewData: { answers: {}, rationales: {} },
    });

    const reviewedProposalIds = await listReviewedProposalIdsForExport({
      processInstanceId: context.instance.instance.id,
      proposalIds: [
        submitted.proposal.id,
        draft.proposal.id,
        unstarted.proposal.id,
      ],
    });

    expect([...reviewedProposalIds]).toEqual([submitted.proposal.id]);
  });
});
