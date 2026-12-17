import { mockCollab } from '@op/collab/testing';
import { type FormJsonSchema, parseProposalData } from '@op/common';
import {
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { ProposalReviewState } from '@op/db/schema';

export const REVIEW_PHASE = 'review';

/** A review form with a yes/no, a scored and a multiple choice criterion, and a text field. */
export const answerFilterReviewForm: FormJsonSchema = {
  type: 'object',
  'x-field-order': ['feasible', 'impact', 'themes', 'notes'],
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
    impact: {
      type: 'integer',
      title: 'Impact',
      'x-format': 'dropdown',
      minimum: 1,
      maximum: 3,
      oneOf: [
        { const: 1, title: '1' },
        { const: 2, title: '2' },
        { const: 3, title: '3' },
      ],
    },
    themes: {
      type: 'array',
      title: 'Themes',
      'x-format': 'dropdown',
      items: {
        type: 'string',
        oneOf: [
          { const: 'water', title: 'Water' },
          { const: 'food', title: 'Food' },
        ],
      },
    },
    notes: { type: 'string', title: 'Notes', 'x-format': 'long-text' },
  },
};

/**
 * One reviewer with four assignments in the review phase: three with a review
 * (two drafts, one submitted) and one with no review.
 */
export async function createAnsweredReviewQueue(
  testData: TestReviewsDataManager,
) {
  const context = await testData.createContext();
  await testData.setCurrentPhase(context.instance.instance.id, REVIEW_PHASE);
  await testData.setReviewFormSchema(context, answerFilterReviewForm);

  const waterAndFood = await testData.createReviewAssignment({
    context,
    title: 'Water and food',
  });
  const reviewer = waterAndFood.reviewer;
  const foodOnly = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'Food only',
  });
  const lowImpact = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'Low impact',
  });
  const unreviewed = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'Not reviewed',
  });

  for (const created of [waterAndFood, foodOnly, lowImpact, unreviewed]) {
    const { collaborationDocId } = parseProposalData(
      created.proposal.proposalData,
    );
    if (!collaborationDocId) {
      throw new Error('Proposal has no collaboration document');
    }
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
    });
  }

  await Promise.all([
    createProposalReview({
      assignmentId: waterAndFood.assignment.id,
      reviewData: {
        answers: { feasible: 'yes', impact: 3, themes: ['water', 'food'] },
      },
    }),
    createProposalReview({
      assignmentId: foodOnly.assignment.id,
      state: ProposalReviewState.SUBMITTED,
      submittedAt: new Date().toISOString(),
      reviewData: {
        answers: { feasible: 'no', impact: 3, themes: ['food'] },
      },
    }),
    createProposalReview({
      assignmentId: lowImpact.assignment.id,
      reviewData: { answers: { feasible: 'yes', impact: 1 } },
    }),
  ]);

  return {
    context,
    reviewer,
    instanceId: context.instance.instance.id,
    waterAndFood,
    foodOnly,
    lowImpact,
    unreviewed,
  };
}
