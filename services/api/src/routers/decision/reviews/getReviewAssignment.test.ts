import { mockCollab, textFragment } from '@op/collab/testing';
import { type FormJsonSchema, parseProposalData } from '@op/common';
import {
  createProposalReview,
  createRevisionRequest,
  reviseProposal,
  TestReviewsDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import {
  ProposalReviewAssignmentStatus,
  ProposalReviewRequestState,
  ProposalReviewState,
} from '@op/db/schema';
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

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

function collaborationDocIdOf(proposalData: unknown): string {
  const { collaborationDocId } = parseProposalData(proposalData);
  if (!collaborationDocId) {
    throw new Error('Test proposal has no collaboration document');
  }
  return collaborationDocId;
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

describe.concurrent('getReviewAssignment', () => {
  it('returns the assignment using the live proposal when no history snapshot exists', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      title: 'Live Proposal Review',
    });

    const collaborationDocId = collaborationDocIdOf(
      created.proposal.proposalData,
    );
    seedMockCollab(collaborationDocId);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });

    expect(result).toMatchObject({
      assignment: {
        id: created.assignment.id,
        proposal: {
          id: created.proposal.id,
        },
      },
      review: null,
      revisionRequest: null,
    });
  });

  it('redacts the author when they chose anonymity on the process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      title: 'Anonymous Author Review',
    });

    const collaborationDocId = collaborationDocIdOf(
      created.proposal.proposalData,
    );
    seedMockCollab(collaborationDocId);

    const authorCaller = await createAuthenticatedCaller(created.author.email);
    await setAnonymousParticipation(created.instance.instance.id);
    await authorCaller.decision.setProcessVisibility({
      processInstanceId: created.instance.instance.id,
      isAnonymous: true,
    });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });

    expect(result.assignment.proposal.submittedBy).toMatchObject({
      isAnonymous: true,
      slug: '',
      name: '',
      participantNumber: expect.any(Number),
    });
    expect(result.assignment.proposal.submittedBy?.avatarImage ?? null).toBe(
      null,
    );
  });

  it('flags a submitted review as out of date once the proposal moves on, and serves the live content', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      title: 'Community Garden Expansion',
    });
    await testData.setReviewFormSchema(created.context, reviewFormSchema);
    await testData.setCurrentPhase(
      created.context.instance.instance.id,
      'review',
    );

    const collaborationDocId = collaborationDocIdOf(
      created.proposal.proposalData,
    );
    seedMockCollab(collaborationDocId);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );

    await reviewerCaller.decision.submitReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 5 }, rationales: {} },
    });

    const fresh = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });
    expect(fresh.isReviewOutOfDate).toBe(false);

    await reviseProposal({
      proposalId: created.proposal.id,
      proposalData: { title: 'Community Garden Expansion (revised)' },
    });

    const stale = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });

    expect(stale.isReviewOutOfDate).toBe(true);
    expect(stale.assignment.proposal.proposalData.title).toBe(
      'Community Garden Expansion (revised)',
    );
    expect(stale.assignment.status).toBe(
      ProposalReviewAssignmentStatus.COMPLETED,
    );

    await reviewerCaller.decision.updateReview({
      assignmentId: created.assignment.id,
      reviewData: { answers: { impact: 1 }, rationales: {} },
    });

    const reaffirmed = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });
    expect(reaffirmed.isReviewOutOfDate).toBe(false);
  });

  it('reads a proposal with its own form under that form, not the instance template', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      title: 'Community Garden Expansion',
    });
    const entryForm = await insertFormSchema({
      processInstanceId: created.context.instance.instance.id,
      name: 'Ballot entry',
      schema: entrySchema,
    });
    await attachFormSchema(created.proposal.id, entryForm.id);
    seedFragmentsForBothForms(created.proposal.proposalData);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });

    const { proposal } = result.assignment;
    expect(proposal.formSchema).toEqual(entrySchema);
    expect(proposal.htmlContent).toHaveProperty('ballotDescription');
    expect(proposal.htmlContent).not.toHaveProperty('summary');
  });

  it('returns the reviewer assignment with rubric and saved draft', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      title: 'Community Garden Expansion',
    });

    const collaborationDocId = collaborationDocIdOf(
      created.proposal.proposalData,
    );
    seedMockCollab(collaborationDocId);

    const [, , , reviewerCaller] = await Promise.all([
      testData.setReviewFormSchema(created.context, reviewFormSchema),
      testData.attachFileToProposal({
        proposalId: created.proposal.id,
        uploadedByProfileId: created.author.profileId,
        fileName: 'community-garden-budget.pdf',
      }),
      createProposalReview({
        assignmentId: created.assignment.id,
        state: ProposalReviewState.DRAFT,
        reviewData: {
          answers: { impact: 5 },
          rationales: { impact: 'Strong fit' },
        },
        overallComment: 'Promising proposal',
      }),
      createAuthenticatedCaller(created.reviewer.email),
    ]);
    const result = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });

    expect(result).toMatchObject({
      assignment: {
        id: created.assignment.id,
        status: ProposalReviewAssignmentStatus.PENDING,
        proposal: {
          id: created.proposal.id,
          likesCount: 0,
          followersCount: 0,
          commentsCount: 0,
          attachments: expect.arrayContaining([
            expect.objectContaining({
              proposalId: created.proposal.id,
              attachment: expect.objectContaining({
                fileName: 'community-garden-budget.pdf',
              }),
            }),
          ]),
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
    });
  });

  it('returns null review when reviewer has not started', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      title: 'Fresh Assignment',
    });

    const collaborationDocId = collaborationDocIdOf(
      created.proposal.proposalData,
    );
    seedMockCollab(collaborationDocId);

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });

    expect(result).toMatchObject({
      assignment: {
        id: created.assignment.id,
        status: ProposalReviewAssignmentStatus.PENDING,
        proposal: {
          id: created.proposal.id,
        },
      },
      review: null,
      revisionRequest: null,
    });
  });

  it('returns the revision request when one exists', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment({
      title: 'Proposal Needing Revision',
      status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
    });

    const collaborationDocId = collaborationDocIdOf(
      created.proposal.proposalData,
    );
    seedMockCollab(collaborationDocId);

    const revisionRequest = await createRevisionRequest({
      assignmentId: created.assignment.id,
      requestComment: 'Please add more budget detail.',
    });

    const reviewerCaller = await createAuthenticatedCaller(
      created.reviewer.email,
    );
    const result = await reviewerCaller.decision.getReviewAssignment({
      assignmentId: created.assignment.id,
    });

    expect(result).toMatchObject({
      assignment: {
        id: created.assignment.id,
        status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
      },
      review: null,
      revisionRequest: {
        id: revisionRequest.id,
        assignmentId: created.assignment.id,
        state: ProposalReviewRequestState.REQUESTED,
        requestComment: 'Please add more budget detail.',
      },
    });
  });

  it('rejects access for a different reviewer', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment();
    const otherReviewer = await testData.createReviewer(created.context);

    const collaborationDocId = collaborationDocIdOf(
      created.proposal.proposalData,
    );
    seedMockCollab(collaborationDocId);

    const otherCaller = await createAuthenticatedCaller(otherReviewer.email);

    await expect(
      otherCaller.decision.getReviewAssignment({
        assignmentId: created.assignment.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });
});

describeDecisionAccessTierGating('getReviewAssignment', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      await testData.createContext();

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.getReviewAssignment({
          assignmentId: crypto.randomUUID(),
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
        caller.decision.getReviewAssignment({
          assignmentId: crypto.randomUUID(),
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
        caller.decision.getReviewAssignment({
          assignmentId: crypto.randomUUID(),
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
        caller.decision.getReviewAssignment({
          assignmentId: crypto.randomUUID(),
        }),
      ).rejects.not.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),
});
