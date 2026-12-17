import { mockCollab, textFragment } from '@op/collab/testing';
import {
  type DecisionSchemaDefinition,
  type FormJsonSchema,
  parseProposalData,
} from '@op/common';
import {
  closeOpenProposalHistory,
  createProposalReview,
  createReviewAssignment as createReviewAssignmentRow,
  createRevisionRequest,
  reviseProposal,
  TestReviewsDataManager,
} from '@op/common/testing';
import {
  ProposalRelationshipType,
  ProposalReviewAssignmentStatus,
  ProposalReviewRequestState,
  ProposalReviewState,
  proposalCategories,
  proposalRelationships,
  proposalReviewAssignments,
  taxonomyTerms,
} from '@op/db/schema';
import { db } from '@op/db/test';
import { eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  attachFormSchema,
  entrySchema,
  insertFormSchema,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { createAnsweredReviewQueue } from '../../../test/helpers/reviewAnswerTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

const reviewFormSchema: FormJsonSchema = {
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
        { const: 5, title: 'High' },
      ],
    },
  },
  required: ['impact'],
};

/** Phase the fixtures pin assignments to (`createReviewScenario`'s default). */
const REVIEW_PHASE = 'review';

const FEASIBILITY_PHASE = 'feasibility';
const COMMUNITY_PHASE = 'community';

const twoReviewPhaseSchema = {
  id: 'two-review-phases',
  version: '1.0.0',
  name: 'Two Review Phases',
  description: 'Feasibility review followed by a community review.',
  phases: [
    {
      id: 'submission',
      name: 'Proposal Submission',
      rules: {
        proposals: { submit: true },
        advancement: { method: 'date' as const, endDate: '2026-01-01' },
      },
    },
    {
      id: FEASIBILITY_PHASE,
      name: 'Feasibility Review',
      rules: {
        reviews: { submit: true },
        advancement: { method: 'date' as const, endDate: '2026-01-02' },
      },
    },
    {
      id: COMMUNITY_PHASE,
      name: 'Community Review',
      rules: {
        reviews: { submit: true },
        advancement: { method: 'date' as const, endDate: '2026-01-03' },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/** The default context starts on `'submission'`; the queue reads the current phase. */
async function createReviewPhaseContext(testData: TestReviewsDataManager) {
  const context = await testData.createContext();
  await testData.setCurrentPhase(context.instance.instance.id, REVIEW_PHASE);
  return context;
}

/** Two-review-phase instance sitting on the second (community) review phase. */
async function createTwoReviewPhaseContext(testData: TestReviewsDataManager) {
  const context = await testData.createContext({
    processSchema: twoReviewPhaseSchema,
  });
  await testData.setCurrentPhase(context.instance.instance.id, COMMUNITY_PHASE);
  return context;
}

async function attachCategoryToProposal({
  proposalId,
  label,
}: {
  proposalId: string;
  label: string;
}) {
  const [term] = await db
    .insert(taxonomyTerms)
    .values({
      termUri: `${label.toLowerCase()}-${proposalId}`,
      label,
    })
    .returning();
  if (!term) {
    throw new Error('failed to create taxonomy term');
  }

  await db
    .insert(proposalCategories)
    .values({ proposalId, taxonomyTermId: term.id });

  return term;
}

function seedMockCollab(collaborationDocId: string) {
  mockCollab.setDocResponse(collaborationDocId, {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Community garden proposal content' }],
      },
    ],
  });
}

/**
 * Seeds the mock collab doc for a created proposal, narrowing `proposalData`
 * instead of asserting its shape.
 */
function seedProposalCollab(proposal: { proposalData: unknown }) {
  const data = proposal.proposalData;
  if (
    typeof data !== 'object' ||
    data === null ||
    !('collaborationDocId' in data) ||
    typeof data.collaborationDocId !== 'string'
  ) {
    throw new Error('proposal has no collaborationDocId');
  }

  seedMockCollab(data.collaborationDocId);
}

type QueueCaller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;

/** Walks every page; throws if a cursor fails to advance. */
async function collectPages(
  caller: QueueCaller,
  input: Omit<
    Parameters<QueueCaller['decision']['listReviewAssignments']>[0],
    'cursor'
  >,
) {
  const ids: string[] = [];
  const totals: number[] = [];
  let cursor: string | null = null;

  for (let page = 0; page <= 20; page += 1) {
    const result = await caller.decision.listReviewAssignments({
      ...input,
      cursor,
    });
    ids.push(...result.items.map((entry) => entry.assignment.id));
    totals.push(result.total);
    if (!result.next) {
      return { ids, totals, pageCount: page + 1 };
    }
    cursor = result.next;
  }

  throw new Error('cursor never reached the last page');
}

/** Four assignments: a distinct newest, a pair sharing `assignedAt`, and an undated row. */
async function createPaginationFixture(testData: TestReviewsDataManager) {
  const context = await createReviewPhaseContext(testData);
  const newest = await testData.createReviewAssignment({
    context,
    title: 'Newest',
    assignedAt: '2026-03-01T00:00:00.000Z',
  });
  const reviewer = newest.reviewer;
  const tieOne = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'Tie one',
    assignedAt: '2026-02-01T00:00:00.000Z',
  });
  const tieTwo = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'Tie two',
    assignedAt: '2026-02-01T00:00:00.000Z',
  });
  const undated = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'Undated',
  });

  await db
    .update(proposalReviewAssignments)
    .set({ assignedAt: null })
    .where(eq(proposalReviewAssignments.id, undated.assignment.id));

  const created = [newest, tieOne, tieTwo, undated];
  for (const entry of created) {
    seedProposalCollab(entry.proposal);
  }

  return {
    context,
    reviewer,
    instanceId: context.instance.instance.id,
    newest,
    tieOne,
    tieTwo,
    undated,
    assignmentIds: created.map((entry) => entry.assignment.id),
  };
}

/**
 * Three proposals assigned to one reviewer, all pending for them, with zero,
 * one and two completed reviews by other reviewers.
 */
async function createCoverageFixture(testData: TestReviewsDataManager) {
  const zero = await testData.createReviewAssignment({
    context: await createReviewPhaseContext(testData),
    title: 'Zero completed reviews',
  });
  const context = zero.context;
  const reviewer = zero.reviewer;
  const one = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'One completed review',
  });
  const two = await testData.createReviewAssignment({
    context,
    reviewer,
    title: 'Two completed reviews',
  });

  for (const created of [zero, one, two]) {
    seedProposalCollab(created.proposal);
  }

  const otherA = await testData.createReviewer(context);
  const otherB = await testData.createReviewer(context);
  const instanceId = context.instance.instance.id;
  await createReviewAssignmentRow({
    processInstanceId: instanceId,
    proposalId: one.proposal.id,
    reviewerProfileId: otherA.profileId,
    status: ProposalReviewAssignmentStatus.COMPLETED,
  });
  await createReviewAssignmentRow({
    processInstanceId: instanceId,
    proposalId: two.proposal.id,
    reviewerProfileId: otherA.profileId,
    status: ProposalReviewAssignmentStatus.COMPLETED,
  });
  await createReviewAssignmentRow({
    processInstanceId: instanceId,
    proposalId: two.proposal.id,
    reviewerProfileId: otherB.profileId,
    status: ProposalReviewAssignmentStatus.COMPLETED,
  });

  return { context, reviewer, instanceId, zero, one, two };
}

/** Seeds a fragment per field of both forms, so only the template picks which one is read. */
function seedFragmentsForBothForms(proposalData: unknown) {
  const { collaborationDocId } = parseProposalData(proposalData);
  if (!collaborationDocId) {
    throw new Error('Proposal has no collaboration document');
  }
  mockCollab.setDocFragmentResponses(collaborationDocId, {
    title: textFragment('Community Garden Expansion'),
    summary: textFragment('Text from the summary field'),
    ballotDescription: textFragment('Text from the ballot description'),
  });
}

describe.concurrent('listReviewAssignments pagination', () => {
  for (const sort of ['newest', 'oldest'] as const) {
    it(`pages the ${sort} sort without duplicating, skipping or reordering a row`, async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      const fixture = await createPaginationFixture(testData);
      const caller = await createAuthenticatedCaller(fixture.reviewer.email);
      const input = {
        processInstanceId: fixture.instanceId,
        phaseId: REVIEW_PHASE,
        sort,
      };

      const single = await caller.decision.listReviewAssignments(input);
      const paged = await collectPages(caller, { ...input, limit: 2 });

      expect(single.next).toBeNull();
      expect(paged.pageCount).toBe(2);
      expect(paged.ids).toEqual(
        single.items.map((entry) => entry.assignment.id),
      );
      expect(new Set(paged.ids).size).toBe(fixture.assignmentIds.length);
      // NULLS LAST in both directions, so the undated row never leads.
      expect(paged.ids.at(-1)).toBe(fixture.undated.assignment.id);
      expect(paged.totals).toEqual([4, 4]);
    });
  }

  it('pages the leastReviewed sort across rows that tie on every coverage key', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createReviewPhaseContext(testData);
    const first = await testData.createReviewAssignment({
      context,
      title: 'Untouched one',
    });
    const reviewer = first.reviewer;
    const rest = await Promise.all(
      ['Untouched two', 'Untouched three', 'Untouched four'].map((title) =>
        testData.createReviewAssignment({ context, reviewer, title }),
      ),
    );

    for (const entry of [first, ...rest]) {
      seedProposalCollab(entry.proposal);
    }

    const caller = await createAuthenticatedCaller(reviewer.email);
    const input = {
      processInstanceId: context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      sort: 'leastReviewed' as const,
    };

    const single = await caller.decision.listReviewAssignments(input);
    const paged = await collectPages(caller, { ...input, limit: 2 });

    expect(paged.ids).toEqual(single.items.map((entry) => entry.assignment.id));
    expect(new Set(paged.ids).size).toBe(4);
    expect(paged.totals).toEqual([4, 4]);
  });

  it('pages the leastReviewed sort across rows with different coverage', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const fixture = await createCoverageFixture(testData);
    const caller = await createAuthenticatedCaller(fixture.reviewer.email);

    const paged = await collectPages(caller, {
      processInstanceId: fixture.instanceId,
      phaseId: REVIEW_PHASE,
      sort: 'leastReviewed',
      limit: 1,
    });

    expect(paged.pageCount).toBe(3);
    expect(paged.ids).toEqual([
      fixture.zero.assignment.id,
      fixture.one.assignment.id,
      fixture.two.assignment.id,
    ]);
  });

  it('rejects a cursor it did not mint for that sort', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const fixture = await createPaginationFixture(testData);
    const caller = await createAuthenticatedCaller(fixture.reviewer.email);
    const input = {
      processInstanceId: fixture.instanceId,
      phaseId: REVIEW_PHASE,
      limit: 1,
    };

    const invalid = {
      cause: { name: 'CommonError', message: 'Invalid cursor' },
    };

    await expect(
      caller.decision.listReviewAssignments({
        ...input,
        cursor: 'not-a-cursor',
      }),
    ).rejects.toMatchObject(invalid);

    // Well-formed, but not a queue cursor.
    await expect(
      caller.decision.listReviewAssignments({
        ...input,
        cursor: Buffer.from(JSON.stringify({ offset: -1 })).toString('base64'),
      }),
    ).rejects.toMatchObject(invalid);

    // Minted under one sort, replayed under another.
    const newest = await caller.decision.listReviewAssignments({
      ...input,
      sort: 'newest',
    });
    expect(newest.next).not.toBeNull();
    await expect(
      caller.decision.listReviewAssignments({
        ...input,
        sort: 'oldest',
        cursor: newest.next,
      }),
    ).rejects.toMatchObject(invalid);
  });

  it('counts every match in total while a page returns only its slice', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const fixture = await createPaginationFixture(testData);
    const caller = await createAuthenticatedCaller(fixture.reviewer.email);

    const page = await caller.decision.listReviewAssignments({
      processInstanceId: fixture.instanceId,
      phaseId: REVIEW_PHASE,
      sort: 'newest',
      limit: 1,
    });

    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(4);

    const completed = await caller.decision.listReviewAssignments({
      processInstanceId: fixture.instanceId,
      phaseId: REVIEW_PHASE,
      status: ProposalReviewAssignmentStatus.COMPLETED,
      limit: 1,
    });

    expect(completed.total).toBe(0);
  });
});

describe.concurrent('listReviewAssignments', () => {
  it('returns the assignment using the live proposal when no history snapshot exists', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Live Proposal Review',
    });

    const { collaborationDocId } = created.proposal.proposalData as {
      collaborationDocId: string;
    };
    seedMockCollab(collaborationDocId);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      assignment: {
        id: created.assignment.id,
        proposal: {
          id: created.proposal.id,
        },
      },
    });
  });

  it('reads each proposal under its own form: the form row when it has one, else the instance template', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createReviewPhaseContext(testData);
    const onForm = await testData.createReviewAssignment({
      context,
      title: 'On the form',
    });
    const onInstance = await testData.createReviewAssignment({
      context,
      reviewer: onForm.reviewer,
      title: 'On the instance template',
    });
    const entryForm = await insertFormSchema({
      processInstanceId: context.instance.instance.id,
      name: 'Ballot entry',
      schema: entrySchema,
    });
    await attachFormSchema(onForm.proposal.id, entryForm.id);
    seedFragmentsForBothForms(onForm.proposal.proposalData);
    seedFragmentsForBothForms(onInstance.proposal.proposalData);

    const reviewerCaller = await createAuthenticatedCaller(
      onForm.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    const proposalOf = (proposalId: string) =>
      result.items.find((item) => item.assignment.proposal.id === proposalId)
        ?.assignment.proposal;
    const listedOnForm = proposalOf(onForm.proposal.id);
    const listedOnInstance = proposalOf(onInstance.proposal.id);

    expect(listedOnForm?.proposalTemplate).toEqual(entrySchema);
    expect(listedOnForm?.htmlContent).toHaveProperty('ballotDescription');
    expect(listedOnForm?.htmlContent).not.toHaveProperty('summary');
    expect(listedOnInstance?.proposalTemplate).not.toEqual(entrySchema);
    expect(listedOnInstance?.htmlContent).not.toHaveProperty(
      'ballotDescription',
    );
  });

  it("derives isReviewOutOfDate from the review's version anchor: false, true after an edit, false after a re-affirm", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Staleness Review',
    });
    await testData.setReviewFormSchema(created.context, reviewFormSchema);
    seedProposalCollab(created.proposal);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const listOne = async () => {
      const result = await reviewerCaller.decision.listReviewAssignments({
        processInstanceId: created.context.instance.instance.id,
        phaseId: REVIEW_PHASE,
      });
      const item = result.items.find(
        (a) => a.assignment.id === created.assignment.id,
      );
      if (!item) {
        throw new Error('assignment missing from the review queue');
      }
      return item;
    };

    expect(await listOne()).toMatchObject({ isReviewOutOfDate: false });

    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 5 }, rationales: {} },
    });

    expect(await listOne()).toMatchObject({ isReviewOutOfDate: false });

    await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Staleness Review (revised)' },
    });

    expect(await listOne()).toMatchObject({ isReviewOutOfDate: true });

    await reviewerCaller.decision.updateReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 1 }, rationales: {} },
    });

    const reaffirmed = await listOne();
    expect(reaffirmed).toMatchObject({ isReviewOutOfDate: false });
    expect(reaffirmed.assignment.status).toBe(
      ProposalReviewAssignmentStatus.COMPLETED,
    );
  });

  it('never flags a draft, however far the proposal has moved on', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Draft Staleness Review',
    });
    await testData.setReviewFormSchema(created.context, reviewFormSchema);
    seedProposalCollab(created.proposal);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await reviewerCaller.decision.saveReviewDraft({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 5 }, rationales: {} },
    });

    await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Draft Staleness Review (revised)' },
    });

    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });
    const item = result.items.find(
      (a) => a.assignment.id === created.assignment.id,
    );

    expect(item?.review?.state).toBe(ProposalReviewState.DRAFT);
    expect(item?.isReviewOutOfDate).toBe(false);
  });

  it('falls back to the assignment pin for a submitted review with no anchor', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Legacy Anchor Review',
      status: ProposalReviewAssignmentStatus.COMPLETED,
    });
    await testData.setReviewFormSchema(created.context, reviewFormSchema);
    seedProposalCollab(created.proposal);

    // Pre-anchor-column review: submitted, no anchor, pin still set.
    await createProposalReview({
      assignmentId: created.assignment.id,
      state: ProposalReviewState.SUBMITTED,
      reviewData: { answers: { impact: 5 }, rationales: {} },
      submittedAt: new Date().toISOString(),
    });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    const listOne = async () => {
      const result = await reviewerCaller.decision.listReviewAssignments({
        processInstanceId: created.context.instance.instance.id,
        phaseId: REVIEW_PHASE,
      });
      const item = result.items.find(
        (a) => a.assignment.id === created.assignment.id,
      );
      if (!item) {
        throw new Error('assignment missing from the review queue');
      }
      return item;
    };

    const beforeEdit = await listOne();
    expect(beforeEdit.review?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(beforeEdit.isReviewOutOfDate).toBe(false);

    await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Legacy Anchor Review (revised)' },
    });

    expect((await listOne()).isReviewOutOfDate).toBe(true);
  });

  it('resolves staleness per proposal across a page of stale, current and pending assignments', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const stale = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Mixed Page Stale',
    });
    const context = stale.context;
    const reviewer = stale.reviewer;
    const current = await testData.createReviewAssignment({
      context,
      reviewer,
      title: 'Mixed Page Current',
    });
    const pending = await testData.createReviewAssignment({
      context,
      reviewer,
      title: 'Mixed Page Pending',
    });
    await testData.setReviewFormSchema(context, reviewFormSchema);

    for (const created of [stale, current, pending]) {
      seedProposalCollab(created.proposal);
    }

    const reviewerCaller = await createAuthenticatedCaller(reviewer.email);

    for (const created of [stale, current]) {
      await reviewerCaller.decision.submitReview({
        assignmentId: created.assignment.id,
        reviewData: { answers: { impact: 5 }, rationales: {} },
      });
    }

    await reviseProposal({
      proposalId: stale.proposal.id,
      proposalData: { title: 'Mixed Page Stale (revised)' },
    });

    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    expect(result.items).toHaveLength(3);

    const outOfDateByProposalId = new Map(
      result.items.map((entry) => [
        entry.assignment.proposal.id,
        entry.isReviewOutOfDate,
      ]),
    );

    expect(outOfDateByProposalId.get(stale.proposal.id)).toBe(true);
    expect(outOfDateByProposalId.get(current.proposal.id)).toBe(false);
    expect(outOfDateByProposalId.get(pending.proposal.id)).toBe(false);
  });

  it('never flags a submitted review when both the review anchor and the assignment pin are null', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Unanchored Review',
      status: ProposalReviewAssignmentStatus.COMPLETED,
    });
    await testData.setReviewFormSchema(created.context, reviewFormSchema);
    seedProposalCollab(created.proposal);

    await createProposalReview({
      assignmentId: created.assignment.id,
      state: ProposalReviewState.SUBMITTED,
      reviewData: { answers: { impact: 5 }, rationales: {} },
      submittedAt: new Date().toISOString(),
    });

    await db
      .update(proposalReviewAssignments)
      .set({ assignedProposalHistoryId: null })
      .where(eq(proposalReviewAssignments.id, created.assignment.id));

    await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Unanchored Review (revised)' },
    });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });
    const item = result.items.find(
      (entry) => entry.assignment.id === created.assignment.id,
    );

    expect(item?.review?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(item?.isReviewOutOfDate).toBe(false);
  });

  it('never flags a submitted review while the proposal has no current version', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Versionless Proposal Review',
    });
    await testData.setReviewFormSchema(created.context, reviewFormSchema);
    seedProposalCollab(created.proposal);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 5 }, rationales: {} },
    });

    await closeOpenProposalHistory({ proposalId: created.proposal.id });

    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });
    const item = result.items.find(
      (entry) => entry.assignment.id === created.assignment.id,
    );

    expect(item?.review?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(item?.isReviewOutOfDate).toBe(false);
  });

  it('flags a submitted review from its own anchor when the assignment pin is null', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Pinless Anchored Review',
    });
    await testData.setReviewFormSchema(created.context, reviewFormSchema);
    seedProposalCollab(created.proposal);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 5 }, rationales: {} },
    });

    await db
      .update(proposalReviewAssignments)
      .set({ assignedProposalHistoryId: null })
      .where(eq(proposalReviewAssignments.id, created.assignment.id));

    await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Pinless Anchored Review (revised)' },
    });

    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });
    const item = result.items.find(
      (entry) => entry.assignment.id === created.assignment.id,
    );

    expect(item?.review?.state).toBe(ProposalReviewState.SUBMITTED);
    expect(item?.isReviewOutOfDate).toBe(true);
  });

  it('returns all assignments for the reviewer in the current phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const first = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Community Garden Expansion',
    });

    const second = await testData.createReviewAssignment({
      context: first.context,
      reviewer: first.reviewer,
      title: 'Youth Arts Festival',
    });

    const { collaborationDocId: docId1 } = first.proposal.proposalData as {
      collaborationDocId: string;
    };
    const { collaborationDocId: docId2 } = second.proposal.proposalData as {
      collaborationDocId: string;
    };
    seedMockCollab(docId1);
    seedMockCollab(docId2);

    const reviewerCaller = await createAuthenticatedCaller(
      first.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: first.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    expect(result.items).toHaveLength(2);
    expect(result.items.map((a) => a.assignment.id)).toEqual(
      expect.arrayContaining([first.assignment.id, second.assignment.id]),
    );
  });

  it('includes rubric template and review data per assignment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Community Garden Expansion',
    });

    const { collaborationDocId } = created.proposal.proposalData as {
      collaborationDocId: string;
    };
    seedMockCollab(collaborationDocId);

    await Promise.all([
      testData.setReviewFormSchema(created.context, reviewFormSchema),
      createProposalReview({
        assignmentId: created.assignment.id,
        state: ProposalReviewState.DRAFT,
        reviewData: {
          answers: { impact: 5 },
          rationales: { impact: 'Strong fit' },
        },
        overallComment: 'Promising proposal',
      }),
    ]);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      assignment: {
        id: created.assignment.id,
        status: ProposalReviewAssignmentStatus.PENDING,
        proposal: {
          id: created.proposal.id,
        },
      },
      reviewFormSchema,
      review: {
        assignmentId: created.assignment.id,
        state: ProposalReviewState.DRAFT,
        reviewData: {
          answers: { impact: 5 },
          rationales: { impact: 'Strong fit' },
        },
        overallComment: 'Promising proposal',
      },
      revisionRequest: null,
    });
  });

  it('includes revision request when one exists for an assignment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Needs Revision',
      status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
    });

    const { collaborationDocId } = created.proposal.proposalData as {
      collaborationDocId: string;
    };
    seedMockCollab(collaborationDocId);

    const revisionRequest = await createRevisionRequest({
      assignmentId: created.assignment.id,
      requestComment: 'Missing budget breakdown.',
    });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      assignment: {
        id: created.assignment.id,
        status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
      },
      revisionRequest: {
        id: revisionRequest.id,
        assignmentId: created.assignment.id,
        state: ProposalReviewRequestState.REQUESTED,
        requestComment: 'Missing budget breakdown.',
      },
    });
  });

  it('orders by least reviewed — fewest completed reviews across all reviewers first', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const { reviewer, instanceId, zero, one, two } =
      await createCoverageFixture(testData);

    const reviewerCaller = await createAuthenticatedCaller(reviewer.email);
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: instanceId,
      phaseId: REVIEW_PHASE,
      sort: 'leastReviewed',
    });

    expect(result.items.map((a) => a.assignment.proposal.id)).toEqual([
      zero.proposal.id,
      one.proposal.id,
      two.proposal.id,
    ]);
  });

  it('surfaces the reviewer’s in-progress assignment first within an equal review-count bucket', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);

    const pending = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Not started',
    });
    const context = pending.context;
    const reviewer = pending.reviewer;
    const inProgress = await testData.createReviewAssignment({
      context,
      reviewer,
      title: 'Picked up',
      status: ProposalReviewAssignmentStatus.IN_PROGRESS,
    });

    for (const created of [pending, inProgress]) {
      const { collaborationDocId } = created.proposal.proposalData as {
        collaborationDocId: string;
      };
      seedMockCollab(collaborationDocId);
    }

    const reviewerCaller = await createAuthenticatedCaller(reviewer.email);
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      sort: 'leastReviewed',
    });

    // Both proposals have zero completed reviews, so the in-progress one wins
    // the tiebreak and leads the list.
    expect(result.items[0]?.assignment.proposal.id).toBe(
      inProgress.proposal.id,
    );
  });

  it('scopes assignments to the requested phase, not the instance’s current one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createTwoReviewPhaseContext(testData);

    // One reviewer, one proposal, an assignment in each review phase.
    const feasibility = await testData.createReviewAssignment({
      context,
      title: 'Reviewed in both phases',
      phaseId: FEASIBILITY_PHASE,
      status: ProposalReviewAssignmentStatus.COMPLETED,
    });
    const communityAssignment = await createReviewAssignmentRow({
      processInstanceId: context.instance.instance.id,
      proposalId: feasibility.proposal.id,
      reviewerProfileId: feasibility.reviewer.profileId,
      phaseId: COMMUNITY_PHASE,
    });

    const { collaborationDocId } = feasibility.proposal.proposalData as {
      collaborationDocId: string;
    };
    seedMockCollab(collaborationDocId);

    const reviewerCaller = await createAuthenticatedCaller(
      feasibility.reviewer.email,
    );

    const past = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: FEASIBILITY_PHASE,
    });
    expect(past.items.map((a) => a.assignment.id)).toEqual([
      feasibility.assignment.id,
    ]);

    const current = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: COMMUNITY_PHASE,
    });
    expect(current.items.map((a) => a.assignment.id)).toEqual([
      communityAssignment.id,
    ]);
  });

  it('counts only the scoped phase’s completed reviews for the least-reviewed sort', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createTwoReviewPhaseContext(testData);
    const instanceId = context.instance.instance.id;

    const coveredNow = await testData.createReviewAssignment({
      context,
      title: 'One completed review this phase',
      phaseId: COMMUNITY_PHASE,
    });
    const reviewer = coveredNow.reviewer;
    const coveredBefore = await testData.createReviewAssignment({
      context,
      reviewer,
      title: 'Two completed reviews last phase',
      phaseId: COMMUNITY_PHASE,
    });

    for (const created of [coveredNow, coveredBefore]) {
      const { collaborationDocId } = created.proposal.proposalData as {
        collaborationDocId: string;
      };
      seedMockCollab(collaborationDocId);
    }

    const otherA = await testData.createReviewer(context);
    const otherB = await testData.createReviewer(context);
    await createReviewAssignmentRow({
      processInstanceId: instanceId,
      proposalId: coveredNow.proposal.id,
      reviewerProfileId: otherA.profileId,
      phaseId: COMMUNITY_PHASE,
      status: ProposalReviewAssignmentStatus.COMPLETED,
    });
    await createReviewAssignmentRow({
      processInstanceId: instanceId,
      proposalId: coveredBefore.proposal.id,
      reviewerProfileId: otherA.profileId,
      phaseId: FEASIBILITY_PHASE,
      status: ProposalReviewAssignmentStatus.COMPLETED,
    });
    await createReviewAssignmentRow({
      processInstanceId: instanceId,
      proposalId: coveredBefore.proposal.id,
      reviewerProfileId: otherB.profileId,
      phaseId: FEASIBILITY_PHASE,
      status: ProposalReviewAssignmentStatus.COMPLETED,
    });

    const reviewerCaller = await createAuthenticatedCaller(reviewer.email);
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: instanceId,
      phaseId: COMMUNITY_PHASE,
      sort: 'leastReviewed',
    });

    // Coverage counts within the scoped phase, so the proposal whose two
    // completions sit in the feasibility phase leads with zero.
    expect(result.items.map((a) => a.assignment.proposal.id)).toEqual([
      coveredBefore.proposal.id,
      coveredNow.proposal.id,
    ]);
  });

  it('filters assignments by category, matching any of the requested categories', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const inDistrictOne = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'District 1 proposal',
    });
    const inDistrictTwo = await testData.createReviewAssignment({
      context: inDistrictOne.context,
      reviewer: inDistrictOne.reviewer,
      title: 'District 2 proposal',
    });
    const uncategorized = await testData.createReviewAssignment({
      context: inDistrictOne.context,
      reviewer: inDistrictOne.reviewer,
      title: 'Uncategorized proposal',
    });

    for (const created of [inDistrictOne, inDistrictTwo, uncategorized]) {
      const { collaborationDocId } = created.proposal.proposalData as {
        collaborationDocId: string;
      };
      seedMockCollab(collaborationDocId);
    }

    const [termOne, termTwo] = await Promise.all([
      attachCategoryToProposal({
        proposalId: inDistrictOne.proposal.id,
        label: 'District 1',
      }),
      attachCategoryToProposal({
        proposalId: inDistrictTwo.proposal.id,
        label: 'District 2',
      }),
    ]);
    // proposalCategories cascades on taxonomyTerms delete, so cleaning up the
    // terms cleans up the join rows too.
    onTestFinished(async () => {
      await db
        .delete(taxonomyTerms)
        .where(inArray(taxonomyTerms.id, [termOne.id, termTwo.id]));
    });

    const reviewerCaller = await createAuthenticatedCaller(
      inDistrictOne.reviewer.email,
    );

    const single = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: inDistrictOne.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      categoryIds: [termOne.id],
    });

    expect(single.items).toHaveLength(1);
    expect(single.items[0]?.assignment.proposal.id).toBe(
      inDistrictOne.proposal.id,
    );

    // Multiple categories OR together — the uncategorized proposal stays out.
    const multiple = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: inDistrictOne.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      categoryIds: [termOne.id, termTwo.id],
    });

    expect(multiple.items.map((a) => a.assignment.proposal.id).sort()).toEqual(
      [inDistrictOne.proposal.id, inDistrictTwo.proposal.id].sort(),
    );
  });

  it('returns empty list when the category matches no proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'Uncategorized proposal',
    });

    const { collaborationDocId } = created.proposal.proposalData as {
      collaborationDocId: string;
    };
    seedMockCollab(collaborationDocId);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      categoryIds: [crypto.randomUUID()],
    });

    expect(result.items).toHaveLength(0);
  });

  it('filters assignments to a single proposal by its profile id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const target = await testData.createReviewAssignment({
      context: await createReviewPhaseContext(testData),
      title: 'The proposal under review',
    });
    const context = target.context;
    const reviewer = target.reviewer;
    const other = await testData.createReviewAssignment({
      context,
      reviewer,
      title: 'Another proposal',
    });

    for (const created of [target, other]) {
      seedProposalCollab(created.proposal);
    }

    // A second reviewer on the same proposal — their assignment must stay out.
    const otherReviewer = await testData.createReviewer(context);
    await createReviewAssignmentRow({
      processInstanceId: context.instance.instance.id,
      proposalId: target.proposal.id,
      reviewerProfileId: otherReviewer.profileId,
      phaseId: REVIEW_PHASE,
    });

    const reviewerCaller = await createAuthenticatedCaller(reviewer.email);
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      proposalProfileId: target.proposal.profileId,
    });

    expect(result.items.map((a) => a.assignment.id)).toEqual([
      target.assignment.id,
    ]);
  });

  it('scopes a proposal’s assignments to the requested phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createTwoReviewPhaseContext(testData);

    // The instance sits on the community phase; the assignment is pinned to the
    // feasibility phase it was created in.
    const feasibility = await testData.createReviewAssignment({
      context,
      title: 'Reviewed in the earlier phase',
      phaseId: FEASIBILITY_PHASE,
    });

    seedProposalCollab(feasibility.proposal);

    const reviewerCaller = await createAuthenticatedCaller(
      feasibility.reviewer.email,
    );

    const ownPhase = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: FEASIBILITY_PHASE,
      proposalProfileId: feasibility.proposal.profileId,
    });
    expect(ownPhase.items.map((a) => a.assignment.id)).toEqual([
      feasibility.assignment.id,
    ]);

    const otherPhase = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      proposalProfileId: feasibility.proposal.profileId,
      phaseId: COMMUNITY_PHASE,
    });
    expect(otherPhase.items).toHaveLength(0);
  });

  it('breaks an assignedAt tie by id, keeping the newest sort deterministic', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createReviewPhaseContext(testData);

    // One batch insert shares `assignedAt`, so the id tie-break sets the order.
    const assignedAt = '2026-03-01T00:00:00.000Z';
    const first = await testData.createReviewAssignment({
      context,
      title: 'Assigned in one batch',
      assignedAt,
    });
    const second = await testData.createReviewAssignment({
      context,
      reviewer: first.reviewer,
      title: 'Assigned in the same batch',
      assignedAt,
    });

    for (const created of [first, second]) {
      seedProposalCollab(created.proposal);
    }

    const reviewerCaller = await createAuthenticatedCaller(
      first.reviewer.email,
    );
    const result = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      sort: 'newest',
    });

    expect(result.items.map((a) => a.assignment.id)).toEqual(
      [first.assignment.id, second.assignment.id].sort().reverse(),
    );
  });

  it('rejects a phaseId that does not exist on the instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createReviewPhaseContext(testData);

    const reviewerCaller = await createAuthenticatedCaller(
      context.defaultReviewer.email,
    );

    await expect(
      reviewerCaller.decision.listReviewAssignments({
        processInstanceId: context.instance.instance.id,
        phaseId: 'this-phase-does-not-exist',
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('returns an empty list for an admin with no assignments on the proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createReviewPhaseContext(testData);
    const reviewer = await testData.createReviewer(context);
    const created = await testData.createReviewAssignment({
      context,
      reviewer,
      title: 'Someone else’s assignment',
    });

    seedProposalCollab(created.proposal);

    // The context's default user is an instance admin, not the assignee.
    const adminCaller = await createAuthenticatedCaller(
      context.defaultReviewer.email,
    );
    const result = await adminCaller.decision.listReviewAssignments({
      processInstanceId: context.instance.instance.id,
      phaseId: REVIEW_PHASE,
      proposalProfileId: created.proposal.profileId,
    });

    expect(result.items).toHaveLength(0);
  });

  it('returns empty list when reviewer has no assignments', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment();
    const otherReviewer = await testData.createReviewer(created.context);

    const otherCaller = await createAuthenticatedCaller(otherReviewer.email);
    const result = await otherCaller.decision.listReviewAssignments({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    expect(result.items).toHaveLength(0);
  });

  it('rejects access for users without review permissions', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment();

    // Author doesn't have review access
    const authorCaller = await createAuthenticatedCaller(created.author.email);

    await expect(
      authorCaller.decision.listReviewAssignments({
        processInstanceId: created.context.instance.instance.id,
        phaseId: REVIEW_PHASE,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });

  it('drops an assignment whose proposal was merged away', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await createReviewPhaseContext(testData);
    const merged = await testData.createReviewAssignment({
      context,
      title: 'Merged Away Proposal',
    });
    // Same context, so the same reviewer holds both assignments.
    const survivor = await testData.createReviewAssignment({
      context,
      reviewer: merged.reviewer,
      title: 'Surviving Proposal',
    });
    const instanceId = context.instance.instance.id;

    for (const created of [merged, survivor]) {
      seedProposalCollab(created.proposal);
    }

    const reviewerCaller = await createAuthenticatedCaller(
      merged.reviewer.email,
    );

    const before = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: instanceId,
      phaseId: REVIEW_PHASE,
    });
    expect(before.items).toHaveLength(2);

    // The edge directly rather than through mergeProposals: what's under test is
    // the read, and the assignment already exists at this point either way.
    await db.insert(proposalRelationships).values({
      processInstanceId: instanceId,
      sourceProposalId: merged.proposal.id,
      targetProposalId: survivor.proposal.id,
      relationshipType: ProposalRelationshipType.MERGED,
    });

    const after = await reviewerCaller.decision.listReviewAssignments({
      processInstanceId: instanceId,
      phaseId: REVIEW_PHASE,
    });

    expect(after.items.map((entry) => entry.assignment.proposal.id)).toEqual([
      survivor.proposal.id,
    ]);
  });
});

describe.concurrent('listReviewAssignments answer filter', () => {
  it('matches a single choice answer in a draft and in a submitted review, and never an assignment with no review', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);

    const result = await caller.decision.listReviewAssignments({
      processInstanceId: queue.instanceId,
      phaseId: REVIEW_PHASE,
      answerFilter: { feasible: ['yes', 'no'] },
    });

    expect(new Set(result.items.map((entry) => entry.assignment.id))).toEqual(
      new Set([
        queue.waterAndFood.assignment.id,
        queue.foodOnly.assignment.id,
        queue.lowImpact.assignment.id,
      ]),
    );
    expect(result.total).toBe(3);
  });

  it('matches any value inside one field and every field, and finds a value inside a multiple choice answer', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);
    const input = {
      processInstanceId: queue.instanceId,
      phaseId: REVIEW_PHASE,
    };

    const [scored, scoredAndFeasible, themed] = await Promise.all([
      caller.decision.listReviewAssignments({
        ...input,
        answerFilter: { impact: [1, 3] },
      }),
      caller.decision.listReviewAssignments({
        ...input,
        answerFilter: { impact: [3], feasible: ['yes'] },
      }),
      caller.decision.listReviewAssignments({
        ...input,
        answerFilter: { themes: ['food'] },
      }),
    ]);

    expect(scored.total).toBe(3);
    expect(scoredAndFeasible.items.map((entry) => entry.assignment.id)).toEqual(
      [queue.waterAndFood.assignment.id],
    );
    expect(new Set(themed.items.map((entry) => entry.assignment.id))).toEqual(
      new Set([queue.waterAndFood.assignment.id, queue.foodOnly.assignment.id]),
    );
  });

  it('pages a filtered list without losing a row and keeps the filtered total on every page', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);

    const { ids, totals, pageCount } = await collectPages(caller, {
      processInstanceId: queue.instanceId,
      phaseId: REVIEW_PHASE,
      sort: 'leastReviewed',
      limit: 1,
      answerFilter: { feasible: ['yes'] },
    });

    expect(new Set(ids)).toEqual(
      new Set([
        queue.waterAndFood.assignment.id,
        queue.lowImpact.assignment.id,
      ]),
    );
    expect(pageCount).toBe(2);
    expect(totals).toEqual([2, 2]);
  });

  it('rejects a field or a value that the review form does not have', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);
    const input = {
      processInstanceId: queue.instanceId,
      phaseId: REVIEW_PHASE,
    };

    await expect(
      caller.decision.listReviewAssignments({
        ...input,
        answerFilter: { notes: ['anything'] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      caller.decision.listReviewAssignments({
        ...input,
        answerFilter: { impact: ['3'] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });
});

describeDecisionAccessTierGating('listReviewAssignments', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      const context = await testData.createContext();

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.listReviewAssignments({
          processInstanceId: context.instance.instance.id,
          phaseId: REVIEW_PHASE,
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      const context = await testData.createContext();

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.listReviewAssignments({
          processInstanceId: context.instance.instance.id,
          phaseId: REVIEW_PHASE,
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      const context = await testData.createContext();

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.listReviewAssignments({
          processInstanceId: context.instance.instance.id,
          phaseId: REVIEW_PHASE,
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

      const result = await caller.decision.listReviewAssignments({
        processInstanceId: context.instance.instance.id,
        phaseId: REVIEW_PHASE,
      });
      expect(result.items).toBeDefined();
    },
  ),
});
