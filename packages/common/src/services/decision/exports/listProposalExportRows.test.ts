import {
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProposalReviewState } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { detachProposalForModeration } from '../detachProposalForModeration';
import type { ProposalExportReviewField } from '../schemas/proposalExportReviewFields';
import type { FormJsonSchema } from '../types';
import type { ProposalForExport } from './generateProposalsCsv';
import { listProposalExportRows } from './listProposalExportRows';

const rubric: FormJsonSchema = {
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
    topic: { type: 'string', title: 'Topic', 'x-format': 'short-text' },
  },
  'x-field-order': ['feasible', 'topic'],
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

type ProposalExportRows = Awaited<ReturnType<typeof listProposalExportRows>>;

const summarizePhases = ({ reviewPhases }: ProposalExportRows) =>
  reviewPhases.map(({ phaseId, fieldKeys }) => ({ phaseId, fieldKeys }));

/** The phase ids of each row's own reviews, then of each source's reviews. */
const listReviewPhaseIds = ({ rows }: ProposalExportRows) =>
  rows.flatMap((row) =>
    [row.reviews, ...row.sources.map((source) => source.reviews)].map(
      (reviews) => reviews.map((review) => review.phaseId),
    ),
  );

describe.concurrent('listProposalExportRows', () => {
  /**
   * A developed proposal with its own review in `review`, an older source with
   * a review in `voting`, a newer source with only a draft review, and a
   * source with a submitted review behind a deleted edge.
   */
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
    await testData.setPhaseRubricForm(instanceId, 'review', rubric);
    await testData.setPhaseRubricForm(instanceId, 'voting', rubric);

    const createWithReview = async ({
      phaseId,
      state,
      topic,
      submittedAt = null,
    }: {
      phaseId: string;
      state: ProposalReviewState;
      topic: string;
      submittedAt?: string | null;
    }) => {
      const { assignment, proposal } = await testData.createReviewAssignment({
        context,
        phaseId,
      });
      await createProposalReview({
        assignmentId: assignment.id,
        state,
        submittedAt,
        reviewData: { answers: { feasible: 'yes', topic }, rationales: {} },
      });
      return proposal;
    };

    const developed = await createWithReview({
      phaseId: 'review',
      state: ProposalReviewState.SUBMITTED,
      topic: 'Roads',
      submittedAt: '2026-02-01T10:00:00.000Z',
    });
    const olderSource = await createWithReview({
      phaseId: 'voting',
      state: ProposalReviewState.SUBMITTED,
      topic: 'Parks',
      submittedAt: '2026-02-02T10:00:00.000Z',
    });
    const newerSource = await createWithReview({
      phaseId: 'review',
      state: ProposalReviewState.DRAFT,
      topic: 'Library',
    });
    const unlinkedSource = await createWithReview({
      phaseId: 'review',
      state: ProposalReviewState.SUBMITTED,
      topic: 'Schools',
      submittedAt: '2026-02-03T10:00:00.000Z',
    });

    // Inserted out of edge order, so the test fails if nothing sorts.
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: newerSource.id,
      targetProposalId: developed.id,
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: olderSource.id,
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

    const listRows = (reviewFields?: ProposalExportReviewField[]) =>
      listProposalExportRows({
        processInstanceId: instanceId,
        proposals: [toProposalForExport(developed)],
        reviewFields,
      });

    const reviewer = await db.query.profiles.findFirst({
      where: { id: context.defaultReviewer.profileId },
      columns: { name: true },
    });
    if (!reviewer) {
      throw new Error('The default reviewer has no profile');
    }

    return {
      testData,
      instanceId,
      listRows,
      developed,
      olderSource,
      newerSource,
      reviewerName: reviewer.name,
    };
  };

  it('gives a developed proposal its own submitted reviews and its live sources oldest edge first, each with its own submitted reviews, reviewer name and submit time', async ({
    task,
    onTestFinished,
  }) => {
    const { listRows, developed, olderSource, newerSource, reviewerName } =
      await createDevelopedProposal({ task, onTestFinished });

    const result = await listRows();

    expect(summarizePhases(result)).toEqual([
      { phaseId: 'review', fieldKeys: ['feasible', 'topic'] },
      { phaseId: 'voting', fieldKeys: ['feasible', 'topic'] },
    ]);
    expect(result.rows).toEqual([
      {
        proposal: toProposalForExport(developed),
        reviews: [
          {
            phaseId: 'review',
            answers: { feasible: 'yes', topic: 'Roads' },
            reviewerName,
            reviewerParticipantNumber: null,
            submittedAt: '2026-02-01T10:00:00.000Z',
          },
        ],
        hasSubmittedReview: true,
        sources: [
          {
            proposal: expect.objectContaining({
              id: olderSource.id,
              profileId: olderSource.profileId,
            }),
            reviews: [
              {
                phaseId: 'voting',
                answers: { feasible: 'yes', topic: 'Parks' },
                reviewerName,
                reviewerParticipantNumber: null,
                submittedAt: '2026-02-02T10:00:00.000Z',
              },
            ],
            hasSubmittedReview: true,
          },
          {
            proposal: expect.objectContaining({
              id: newerSource.id,
              profileId: newerSource.profileId,
            }),
            reviews: [],
            hasSubmittedReview: false,
          },
        ],
      },
    ]);
  });

  it('reads the rubric of a phase that holds it only as a form row', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();
    const instanceId = context.instance.instance.id;
    await testData.setPhaseRubricForm(instanceId, 'review', rubric);
    const { assignment, proposal } = await testData.createReviewAssignment({
      context,
      phaseId: 'review',
    });
    await createProposalReview({
      assignmentId: assignment.id,
      state: ProposalReviewState.SUBMITTED,
      submittedAt: '2026-02-01T10:00:00.000Z',
      reviewData: {
        answers: { feasible: 'no', topic: 'Roads' },
        rationales: {},
      },
    });

    const result = await listProposalExportRows({
      processInstanceId: instanceId,
      proposals: [toProposalForExport(proposal)],
    });

    expect(summarizePhases(result)).toEqual([
      { phaseId: 'review', fieldKeys: ['feasible', 'topic'] },
    ]);
    expect(result.rows[0]?.reviews.map(({ answers }) => answers)).toEqual([
      { feasible: 'no', topic: 'Roads' },
    ]);
  });

  it('reads each source as a full proposal, also when the instance has moved on from the phase it was listed in', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, developed, olderSource, newerSource } =
      await createDevelopedProposal({ task, onTestFinished });
    await testData.setCurrentPhase(instanceId, 'voting');

    const result = await listProposalExportRows({
      processInstanceId: instanceId,
      proposals: [toProposalForExport(developed)],
    });

    expect(
      result.rows.flatMap((row) =>
        row.sources.map((source) => ({
          id: source.proposal.id,
          profileId: source.proposal.profileId,
          title: source.proposal.profile?.name,
          status: source.proposal.status,
          hasSubmitter: Boolean(source.proposal.submittedBy?.name),
          hasTemplate: Boolean(source.proposal.formSchema),
          hasProposalData: Boolean(source.proposal.proposalData),
        })),
      ),
    ).toEqual(
      [olderSource, newerSource].map((source) => ({
        id: source.id,
        profileId: source.profileId,
        title: 'Community Garden Expansion',
        status: 'submitted',
        hasSubmitter: true,
        hasTemplate: true,
        hasProposalData: true,
      })),
    );
  });

  it('gives a developed proposal no entry for a taken-down source, so neither its link nor its answers are exported', async ({
    task,
    onTestFinished,
  }) => {
    const { listRows, olderSource, newerSource } =
      await createDevelopedProposal({ task, onTestFinished });
    await detachProposalForModeration({ proposalId: olderSource.id });

    const result = await listRows();

    expect(
      result.rows.flatMap((row) =>
        row.sources.map((source) => source.proposal.id),
      ),
    ).toEqual([newerSource.id]);
    expect(listReviewPhaseIds(result)).toEqual([['review'], []]);
  });

  it('reads no review answers for an empty selection, but still marks which proposals have a submitted review', async ({
    task,
    onTestFinished,
  }) => {
    const { listRows } = await createDevelopedProposal({
      task,
      onTestFinished,
    });

    const result = await listRows([]);

    expect(result.reviewPhases).toEqual([]);
    expect(listReviewPhaseIds(result)).toEqual([[], [], []]);
    expect(
      result.rows.flatMap((row) => [
        row.hasSubmittedReview,
        ...row.sources.map((source) => source.hasSubmittedReview),
      ]),
    ).toEqual([true, true, false]);
  });

  it('keeps a selected field in every phase whose rubric has it, or only in its phase when it names one, and keeps nothing for a field that matches no phase', async ({
    task,
    onTestFinished,
  }) => {
    const { listRows } = await createDevelopedProposal({
      task,
      onTestFinished,
    });

    const matchesNothing = {
      phases: [],
      reviewPhaseIds: [[], [], []],
    };
    const cases: {
      reviewFields: ProposalExportReviewField[];
      phases: { phaseId: string; fieldKeys: string[] }[];
      reviewPhaseIds: string[][];
    }[] = [
      {
        reviewFields: [{ key: 'topic' }],
        phases: [
          { phaseId: 'review', fieldKeys: ['topic'] },
          { phaseId: 'voting', fieldKeys: ['topic'] },
        ],
        reviewPhaseIds: [['review'], ['voting'], []],
      },
      {
        reviewFields: [{ key: 'topic', phaseId: 'voting' }],
        phases: [{ phaseId: 'voting', fieldKeys: ['topic'] }],
        reviewPhaseIds: [[], ['voting'], []],
      },
      { reviewFields: [{ key: 'not-in-any-rubric' }], ...matchesNothing },
      {
        reviewFields: [{ key: 'topic', phaseId: 'not-a-phase' }],
        ...matchesNothing,
      },
      // A phase without a rubric.
      {
        reviewFields: [{ key: 'topic', phaseId: 'submission' }],
        ...matchesNothing,
      },
    ];

    for (const { reviewFields, phases, reviewPhaseIds } of cases) {
      const result = await listRows(reviewFields);
      const label = JSON.stringify(reviewFields);

      expect(summarizePhases(result), label).toEqual(phases);
      expect(listReviewPhaseIds(result), label).toEqual(reviewPhaseIds);
    }
  });
});
