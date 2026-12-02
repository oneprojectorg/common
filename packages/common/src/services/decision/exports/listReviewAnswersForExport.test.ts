import {
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { ProposalReviewState } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import type { RubricTemplateSchema } from '../types';
import { listReviewAnswersForExport } from './listReviewAnswersForExport';

const rubric: RubricTemplateSchema = {
  type: 'object',
  properties: {
    feasible: {
      type: 'string',
      title: 'Feasible',
      'x-format': 'dropdown',
      oneOf: [
        { const: 'yes', title: 'Yes' },
        { const: 'no', title: 'No' },
      ],
    },
  },
};

describe.concurrent('listReviewAnswersForExport', () => {
  it('returns the submitted review answers of each listed proposal and ignores a draft review', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();
    const instanceId = context.instance.instance.id;
    await testData.setPhaseRubricTemplate(instanceId, 'review', rubric);

    const submitted = await testData.createReviewAssignment({
      context,
      phaseId: 'review',
    });
    await createProposalReview({
      assignmentId: submitted.assignment.id,
      state: ProposalReviewState.SUBMITTED,
      reviewData: { answers: { feasible: 'yes' }, rationales: {} },
    });

    const draft = await testData.createReviewAssignment({
      context,
      phaseId: 'review',
    });
    await createProposalReview({
      assignmentId: draft.assignment.id,
      state: ProposalReviewState.DRAFT,
      reviewData: { answers: { feasible: 'no' }, rationales: {} },
    });

    const result = await listReviewAnswersForExport({
      processInstanceId: instanceId,
      reviewedProposalIdsByProposalId: new Map([
        [submitted.proposal.id, [submitted.proposal.id]],
        [draft.proposal.id, [draft.proposal.id]],
      ]),
    });

    expect(result.phases.map((phase) => phase.phaseId)).toContain('review');
    expect(result.reviewsByProposalId.get(submitted.proposal.id)).toEqual([
      { phaseId: 'review', answers: { feasible: 'yes' } },
    ]);
    expect(result.reviewsByProposalId.get(draft.proposal.id)).toEqual([]);
  });
});
