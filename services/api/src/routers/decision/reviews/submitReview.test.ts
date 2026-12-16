import type { RubricTemplateSchema } from '@op/common';
import {
  closeOpenProposalHistory,
  reviseProposal,
  TestReviewsDataManager,
} from '@op/common/testing';
import {
  ProposalReviewAssignmentStatus,
  ProposalReviewState,
} from '@op/db/schema';
import { db } from '@op/db/test';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

const rubricTemplate: RubricTemplateSchema = {
  type: 'object',
  'x-field-order': ['impact', 'departments'],
  properties: {
    impact: {
      type: 'integer',
      title: 'Impact',
      'x-format': 'dropdown',
      minimum: 1,
      maximum: 5,
      oneOf: [
        { const: 1, title: 'Low' },
        { const: 2, title: 'Medium' },
        { const: 3, title: 'High' },
      ],
    },
    // "Check all that apply": `x-format` stays on the array and the options
    // move to `items`. Optional, so the criteria-specific tests below can
    // leave it out — the required path is `impact`'s.
    departments: {
      type: 'array',
      title: 'Which departments would this fall under?',
      'x-format': 'dropdown',
      minItems: 1,
      items: {
        type: 'string',
        oneOf: [
          { const: 'a1b2c3d4', title: 'Parks' },
          { const: 'e5f6a7b8', title: 'Transportation' },
          { const: 'c9d0e1f2', title: 'Public Health' },
        ],
      },
    },
  },
  required: ['impact'],
};

/** A second rubric that `rubricTemplate`'s answers do not satisfy. */
const feasibilityRubricTemplate: RubricTemplateSchema = {
  type: 'object',
  'x-field-order': ['feasibility'],
  properties: {
    feasibility: {
      type: 'integer',
      title: 'Feasibility',
      'x-format': 'dropdown',
      minimum: 1,
      maximum: 3,
      oneOf: [
        { const: 1, title: 'Low' },
        { const: 3, title: 'High' },
      ],
    },
  },
  required: ['feasibility'],
};

const singleSelectRubricTemplate: RubricTemplateSchema = {
  type: 'object',
  'x-field-order': ['department'],
  properties: {
    department: {
      type: 'string',
      title: 'Department',
      'x-format': 'dropdown',
      oneOf: [
        { const: 'a1b2c3d4', title: 'Parks' },
        { const: 'e5f6a7b8', title: 'Transportation' },
        { const: 'c9d0e1f2', title: 'Public Health' },
      ],
    },
  },
  required: ['department'],
};

const moneyRubricTemplate: RubricTemplateSchema = {
  type: 'object',
  'x-field-order': ['cost', 'impact'],
  properties: {
    cost: {
      type: 'object',
      title: 'Estimated cost',
      'x-format': 'money',
      properties: {
        amount: { type: 'number', minimum: 0 },
        currency: { type: 'string', const: 'USD', default: 'USD' },
      },
      required: ['amount', 'currency'],
      additionalProperties: false,
    },
    impact: {
      type: 'integer',
      title: 'Impact',
      'x-format': 'dropdown',
      minimum: 1,
      maximum: 5,
      oneOf: [
        { const: 1, title: 'Low' },
        { const: 5, title: 'High' },
      ],
    },
  },
  required: ['cost', 'impact'],
};

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/** Creates an assignment (in its current phase) with the rubric set. */
async function createAssignmentWithRubric(
  testData: TestReviewsDataManager,
  rubric: RubricTemplateSchema = rubricTemplate,
) {
  const created = await testData.createReviewAssignment();
  await testData.setRubricTemplate(created.context, rubric);
  return created;
}

describe.concurrent('submitReview', () => {
  it('submits a valid review and completes the assignment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { impact: 3, departments: ['a1b2c3d4', 'c9d0e1f2'] },
        rationales: { impact: 'Solid execution plan' },
      },
      overallComment: 'Ready to move forward',
    });

    expect(result.state).toBe(ProposalReviewState.SUBMITTED);
    expect(result.submittedAt).toBeTruthy();
    // The multi-select answer keeps its array shape and its option order —
    // `coerceToSchema` leaves an array alone when the schema wants one.
    expect(result.reviewData.answers).toEqual({
      impact: 3,
      departments: ['a1b2c3d4', 'c9d0e1f2'],
    });
    expect(result.reviewData.rationales).toEqual({
      impact: 'Solid execution plan',
    });

    const assignment = await db.query.proposalReviewAssignments.findFirst({
      where: {
        id: created.assignment.id,
      },
      with: { reviews: true },
    });

    expect(assignment?.status).toBe(ProposalReviewAssignmentStatus.COMPLETED);
    expect(assignment?.completedAt).toBeTruthy();
    expect(assignment?.reviews[0]?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(assignment?.reviews[0]?.reviewData).toMatchObject({
      answers: { impact: 3, departments: ['a1b2c3d4', 'c9d0e1f2'] },
      rationales: { impact: 'Solid execution plan' },
    });
  });

  it('accepts submissions with empty rationales', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const result = await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { impact: 2 },
        rationales: {},
      },
    });

    expect(result.state).toBe(ProposalReviewState.SUBMITTED);
    expect(result.reviewData.rationales).toEqual({});
  });

  it('accepts a single-select answer with a known option id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(
      testData,
      singleSelectRubricTemplate,
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { department: 'a1b2c3d4' },
        rationales: {},
      },
    });

    expect(result.state).toBe(ProposalReviewState.SUBMITTED);
    expect(result.reviewData.answers).toEqual({ department: 'a1b2c3d4' });
  });

  it('rejects a single-select answer with an unknown option id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(
      testData,
      singleSelectRubricTemplate,
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await expect(
      reviewerCaller.decision.submitReview({
        assignmentId: created.assignment.id,
        reviewData: {
          answers: { department: 'not-an-option' },
          rationales: {},
        },
      }),
    ).rejects.toThrow('Rubric validation failed');
  });

  it('accepts an array answer for a single-select field by coercing to its first element', async ({
    task,
    onTestFinished,
  }) => {
    // `coerceToSchema` unwraps an array to `value[0]` before validation, so
    // a single-item array of a known option id passes; the stored answer
    // keeps its original array shape since only the validation copy is
    // coerced.
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(
      testData,
      singleSelectRubricTemplate,
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { department: ['e5f6a7b8'] },
        rationales: {},
      },
    });

    expect(result.state).toBe(ProposalReviewState.SUBMITTED);
    expect(result.reviewData.answers).toEqual({ department: ['e5f6a7b8'] });
  });

  it('rejects a multi-select answer containing an option outside oneOf', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await expect(
      reviewerCaller.decision.submitReview({
        assignmentId: created.assignment.id,
        reviewData: {
          answers: { impact: 3, departments: ['a1b2c3d4', 'not-an-option'] },
          rationales: {},
        },
      }),
    ).rejects.toThrow('Rubric validation failed');
  });

  it('rejects an empty multi-select answer', async ({
    task,
    onTestFinished,
  }) => {
    // `minItems: 1` — an empty selection is "unanswered", which the form
    // expresses by dropping the key, so `[]` must never validate.
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await expect(
      reviewerCaller.decision.submitReview({
        assignmentId: created.assignment.id,
        reviewData: {
          answers: { impact: 3, departments: [] },
          rationales: {},
        },
      }),
    ).rejects.toThrow('Rubric validation failed');
  });

  it('rejects a non-array multi-select answer that is not a known option', async ({
    task,
    onTestFinished,
  }) => {
    // A bare scalar is not rejected for being scalar: `coerceToSchema` wraps
    // it to `[value]` when the schema wants an array (the mirror of the
    // single-select case above). What it then validates against is the option
    // list, which is what rejects this one.
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await expect(
      reviewerCaller.decision.submitReview({
        assignmentId: created.assignment.id,
        reviewData: {
          answers: { impact: 3, departments: 'not-an-option' },
          rationales: {},
        },
      }),
    ).rejects.toThrow('Rubric validation failed');
  });

  it('accepts a money answer and stores it verbatim', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(
      testData,
      moneyRubricTemplate,
    );
    await testData.setCurrentPhase(
      created.context.instance.instance.id,
      'review',
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const answers = { cost: { amount: 120000.5, currency: 'USD' }, impact: 5 };
    const result = await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers, rationales: {} },
    });

    expect(result.state).toBe(ProposalReviewState.SUBMITTED);
    expect(result.reviewData.answers).toEqual(answers);

    // Only `impact` scores: 5, not 5 + 120000.5.
    const aggregates = await reviewerCaller.decision.listWithReviewAggregates({
      processInstanceId: created.context.instance.instance.id,
      proposalIds: [created.proposal.id],
    });
    expect(aggregates.items[0]?.aggregates).toMatchObject({
      reviewsSubmittedCount: 1,
      averageScore: 5,
    });
  });

  it('allows a first submit while the assignment phase is the current phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    // createReviewAssignment leaves the instance on the assignment's phase.
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const result = await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    expect(result.state).toBe(ProposalReviewState.SUBMITTED);
  });

  it('rejects a first submit once the instance advances past the assignment phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    // Assignments survive a phase advance, so a never-submitted assignment
    // from an earlier phase is still loadable — it just can't be written.
    await testData.setCurrentPhase(
      created.context.instance.instance.id,
      'voting',
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await expect(
      reviewerCaller.decision.submitReview({
        assignmentId: created.assignment.id,
        reviewData: { answers: { impact: 3 }, rationales: {} },
      }),
    ).rejects.toThrow('the review phase has ended');

    // Nothing was written.
    const review = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(review).toBeUndefined();

    const assignment = await db.query.proposalReviewAssignments.findFirst({
      where: { id: created.assignment.id },
    });
    expect(assignment?.status).not.toBe(
      ProposalReviewAssignmentStatus.COMPLETED,
    );
  });

  it("anchors the review to the proposal's current version and leaves the assignment pin alone", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment();
    await testData.setRubricTemplate(created.context, rubricTemplate);

    const currentHistoryId = await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Community Garden Expansion (revised)' },
    });

    const assignmentBefore = await db.query.proposalReviewAssignments.findFirst(
      {
        where: { id: created.assignment.id },
      },
    );
    expect(assignmentBefore?.assignedProposalHistoryId).not.toBe(
      currentHistoryId,
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    const review = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    const assignmentAfter = await db.query.proposalReviewAssignments.findFirst({
      where: { id: created.assignment.id },
    });

    expect(review?.reviewedProposalHistoryId).toBe(currentHistoryId);
    expect(assignmentAfter?.assignedProposalHistoryId).toBe(
      assignmentBefore?.assignedProposalHistoryId,
    );
  });

  it('re-anchors a draft to the version it is submitted against', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 2 }, rationales: {} },
    });

    const draft = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    const assignmentBefore = await db.query.proposalReviewAssignments.findFirst(
      {
        where: { id: created.assignment.id },
      },
    );

    const revisedHistoryId = await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Community Garden Expansion (revised)' },
    });
    expect(draft?.reviewedProposalHistoryId).not.toBe(revisedHistoryId);

    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    const submitted = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    const assignmentAfter = await db.query.proposalReviewAssignments.findFirst({
      where: { id: created.assignment.id },
    });

    expect(submitted?.reviewedProposalHistoryId).toBe(revisedHistoryId);
    expect(assignmentAfter?.assignedProposalHistoryId).toBe(
      assignmentBefore?.assignedProposalHistoryId,
    );
  });

  it('rejects invalid rubric submissions', async ({ task, onTestFinished }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await expect(
      reviewerCaller.decision.submitReview({
        assignmentId: created.assignment.id,
        reviewData: {
          answers: {},
          rationales: {},
        },
      }),
    ).rejects.toThrow('Rubric validation failed');
  });

  it('submits the review with no version anchor when the proposal has no current version', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    await closeOpenProposalHistory({ proposalId: created.proposal.id });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const result = await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    expect(result.state).toBe(ProposalReviewState.SUBMITTED);

    const review = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(review?.reviewedProposalHistoryId).toBeNull();
  });

  it('stamps a first direct submit with the phase rubric form', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);
    const formSchemaId = await testData.setPhaseRubricForm(
      created.context.instance.instance.id,
      'review',
      rubricTemplate,
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    const review = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(review?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(review?.formSchemaId).toBe(formSchemaId);
  });

  it('keeps the stamp of a draft at submit after the phase links another rubric form, and stamps a new review with the new form', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);
    const instanceId = created.context.instance.instance.id;
    const firstFormSchemaId = await testData.setPhaseRubricForm(
      instanceId,
      'review',
      rubricTemplate,
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 2 }, rationales: {} },
    });

    const secondFormSchemaId = await testData.setPhaseRubricForm(
      instanceId,
      'review',
      feasibilityRubricTemplate,
    );
    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { feasibility: 3 }, rationales: {} },
    });

    const stampedReview = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(stampedReview?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(stampedReview?.formSchemaId).toBe(firstFormSchemaId);

    const next = await testData.createReviewAssignment({
      context: created.context,
    });
    await reviewerCaller.decision.submitReview({
      assignmentId: next.assignment.id,
      reviewData: { answers: { feasibility: 3 }, rationales: {} },
    });

    const newReview = await db.query.proposalReviews.findFirst({
      where: { assignmentId: next.assignment.id },
    });
    expect(newReview?.formSchemaId).toBe(secondFormSchemaId);
  });
});

describeDecisionAccessTierGating('submitReview', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      await testData.createContext();

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.submitReview({
          assignmentId: crypto.randomUUID(),
          reviewData: {},
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      await testData.createContext();

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.submitReview({
          assignmentId: crypto.randomUUID(),
          reviewData: {},
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      await testData.createContext();

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.submitReview({
          assignmentId: crypto.randomUUID(),
          reviewData: {},
        }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      const context = await testData.createContext();

      const caller = await callers.networkJwt(context.defaultReviewer.email);

      await expect(
        caller.decision.submitReview({
          assignmentId: crypto.randomUUID(),
          reviewData: {},
        }),
      ).rejects.not.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),
});
