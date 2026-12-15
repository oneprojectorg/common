import type { RubricTemplateSchema } from '@op/common';
import {
  closeOpenProposalHistory,
  getCurrentProposalHistoryId,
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
  'x-field-order': ['impact'],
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

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/** Creates an assignment (in its current phase) with the rubric set. */
async function createAssignmentWithRubric(
  testData: TestReviewsDataManager,
  opts: { status?: ProposalReviewAssignmentStatus } = {},
) {
  const created = await testData.createReviewAssignment(opts);
  await testData.setRubricTemplate(created.context, rubricTemplate);
  return created;
}

describe.concurrent('saveReviewDraft', () => {
  it('creates a draft and transitions the assignment to IN_PROGRESS', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { impact: 2 },
        rationales: { impact: 'Still weighing tradeoffs' },
      },
    });

    expect(result.state).toBe(ProposalReviewState.DRAFT);
    expect(result.submittedAt).toBeNull();
    expect(result.reviewData.answers).toEqual({ impact: 2 });
    expect(result.reviewData.rationales).toEqual({
      impact: 'Still weighing tradeoffs',
    });

    const assignment = await db.query.proposalReviewAssignments.findFirst({
      where: {
        id: created.assignment.id,
      },
      with: { reviews: true },
    });

    expect(assignment?.status).toBe(ProposalReviewAssignmentStatus.IN_PROGRESS);
    expect(assignment?.completedAt).toBeNull();
    expect(assignment?.reviews[0]?.state).toBe(ProposalReviewState.DRAFT);
    expect(assignment?.reviews[0]?.submittedAt).toBeNull();
  });

  it("anchors the draft to the proposal's current version on every save", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const assignmentBefore = await db.query.proposalReviewAssignments.findFirst(
      { where: { id: created.assignment.id } },
    );

    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 2 }, rationales: {} },
    });

    const firstSave = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(firstSave?.reviewedProposalHistoryId).toBe(
      await getCurrentProposalHistoryId({ proposalId: created.proposal.id }),
    );

    const revisedHistoryId = await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Community Garden Expansion (revised)' },
    });
    expect(firstSave?.reviewedProposalHistoryId).not.toBe(revisedHistoryId);

    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    const secondSave = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(secondSave?.reviewedProposalHistoryId).toBe(revisedHistoryId);

    const assignmentAfter = await db.query.proposalReviewAssignments.findFirst({
      where: { id: created.assignment.id },
    });
    expect(assignmentAfter?.assignedProposalHistoryId).toBe(
      assignmentBefore?.assignedProposalHistoryId,
    );
  });

  it('upserts a single draft row per assignment — last write wins', async ({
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
      reviewData: {
        answers: { impact: 1 },
        rationales: {},
      },
    });

    const second = await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { impact: 3 },
        rationales: { impact: 'Updated rationale' },
      },
    });

    expect(second.state).toBe(ProposalReviewState.DRAFT);
    expect(second.reviewData.answers).toEqual({ impact: 3 });
    expect(second.reviewData.rationales).toEqual({
      impact: 'Updated rationale',
    });

    const reviews = await db.query.proposalReviews.findMany({
      where: {
        assignmentId: created.assignment.id,
      },
    });
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.state).toBe(ProposalReviewState.DRAFT);
  });

  it('refuses to save a draft after the review has been submitted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { impact: 3 },
        rationales: { impact: 'Final' },
      },
    });

    await expect(
      reviewerCaller.decision.saveReviewDraft({
        assignmentId: created.assignment.id,
        reviewData: {
          answers: { impact: 1 },
          rationales: { impact: 'Trying to overwrite' },
        },
      }),
    ).rejects.toThrow('Review has already been submitted');

    const review = await db.query.proposalReviews.findFirst({
      where: {
        assignmentId: created.assignment.id,
      },
    });
    expect(review?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(review?.reviewData).toMatchObject({
      answers: { impact: 3 },
      rationales: { impact: 'Final' },
    });
  });

  it('rejects callers who are not the assigned reviewer', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);
    const otherReviewer = await testData.createReviewer(created.context);

    const otherCaller = await createAuthenticatedCaller(otherReviewer.email);

    await expect(
      otherCaller.decision.saveReviewDraft({
        assignmentId: created.assignment.id,
        reviewData: {
          answers: { impact: 2 },
          rationales: {},
        },
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });

  it('accepts a fully empty payload via schema defaults', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const result = await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: {},
        rationales: {},
      },
    });

    expect(result.state).toBe(ProposalReviewState.DRAFT);
    expect(result.reviewData.answers).toEqual({});
    expect(result.reviewData.rationales).toEqual({});
    expect(result.overallComment).toBeNull();
  });

  it('persists overallComment on the draft and round-trips updates', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const first = await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 2 }, rationales: {} },
      overallComment: 'Initial feedback draft',
    });

    expect(first.overallComment).toBe('Initial feedback draft');

    // Upsert path: an edit to overallComment should overwrite, and clearing
    // it should persist as null.
    const second = await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 2 }, rationales: {} },
      overallComment: 'Revised feedback draft',
    });
    expect(second.overallComment).toBe('Revised feedback draft');

    const cleared = await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 2 }, rationales: {} },
      overallComment: null,
    });
    expect(cleared.overallComment).toBeNull();

    const review = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(review?.state).toBe(ProposalReviewState.DRAFT);
    expect(review?.overallComment).toBeNull();
  });

  it('rejects a draft save once the instance advances past the assignment phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    // Assignments survive a phase advance, so the leftover assignment still
    // loads — but a first draft must not be written against a closed phase.
    await testData.setCurrentPhase(
      created.context.instance.instance.id,
      'voting',
    );

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await expect(
      reviewerCaller.decision.saveReviewDraft({
        assignmentId: created.assignment.id,
        reviewData: { answers: { impact: 2 }, rationales: {} },
      }),
    ).rejects.toThrow('the review phase has ended');

    const review = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(review).toBeUndefined();

    // The status stays PENDING: no draft, so no "review started" transition.
    const assignment = await db.query.proposalReviewAssignments.findFirst({
      where: { id: created.assignment.id },
    });
    expect(assignment?.status).toBe(ProposalReviewAssignmentStatus.PENDING);
  });

  it('does not downgrade non-PENDING assignment statuses', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData, {
      status: ProposalReviewAssignmentStatus.READY_FOR_RE_REVIEW,
    });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: {
        answers: { impact: 2 },
        rationales: {},
      },
    });

    const assignment = await db.query.proposalReviewAssignments.findFirst({
      where: {
        id: created.assignment.id,
      },
    });
    expect(assignment?.status).toBe(
      ProposalReviewAssignmentStatus.READY_FOR_RE_REVIEW,
    );
  });

  it('saves the draft with no version anchor when the proposal has no current version', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await createAssignmentWithRubric(testData);

    await closeOpenProposalHistory({ proposalId: created.proposal.id });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const result = await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 2 }, rationales: {} },
    });

    expect(result.state).toBe(ProposalReviewState.DRAFT);

    const review = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(review?.reviewedProposalHistoryId).toBeNull();
  });

  it('stamps the first draft with the phase rubric form and keeps the stamp after the phase links another', async ({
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

    const firstSave = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(firstSave?.formSchemaId).toBe(firstFormSchemaId);

    const secondFormSchemaId = await testData.setPhaseRubricForm(
      instanceId,
      'review',
      feasibilityRubricTemplate,
    );
    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { feasibility: 3 }, rationales: {} },
    });

    const secondSave = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(secondSave?.reviewData.answers).toEqual({ feasibility: 3 });
    expect(secondSave?.formSchemaId).toBe(firstFormSchemaId);
    expect(secondSave?.formSchemaId).not.toBe(secondFormSchemaId);
  });

  it('leaves a draft saved under a phase without a rubric form unstamped, and stamps it on the next save after the phase links one', async ({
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

    const unstamped = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(unstamped?.state).toBe(ProposalReviewState.DRAFT);
    expect(unstamped?.formSchemaId).toBeNull();

    const formSchemaId = await testData.setPhaseRubricForm(
      created.context.instance.instance.id,
      'review',
      rubricTemplate,
    );
    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    const stamped = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(stamped?.formSchemaId).toBe(formSchemaId);
  });

  it('stamps a draft with the rubric form of a phase that has no rubric in its data, and keeps the stamp on submit', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment();
    const formSchemaId = await testData.setPhaseRubricForm(
      created.context.instance.instance.id,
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

    const draft = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(draft?.formSchemaId).toBe(formSchemaId);

    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 3 }, rationales: {} },
    });

    const submitted = await db.query.proposalReviews.findFirst({
      where: { assignmentId: created.assignment.id },
    });
    expect(submitted?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(submitted?.formSchemaId).toBe(formSchemaId);
  });
});

describeDecisionAccessTierGating('saveReviewDraft', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      await testData.createContext();

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.saveReviewDraft({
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
        caller.decision.saveReviewDraft({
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
        caller.decision.saveReviewDraft({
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
        caller.decision.saveReviewDraft({
          assignmentId: crypto.randomUUID(),
          reviewData: {},
        }),
      ).rejects.not.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),
});
