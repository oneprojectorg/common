import {
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { ProposalReviewState } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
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
    topic: { type: 'string', title: 'Topic', 'x-format': 'short-text' },
  },
  'x-field-order': ['feasible', 'topic'],
};

const summarizePhases = (
  phases: Awaited<ReturnType<typeof listReviewAnswersForExport>>['phases'],
) => phases.map(({ phaseId, fieldKeys }) => ({ phaseId, fieldKeys }));

describe.concurrent('listReviewAnswersForExport', () => {
  // Two phases share one rubric; each has one proposal with one submitted review.
  const createTwoPhaseReviews = async ({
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
    await testData.setPhaseRubricTemplate(instanceId, 'voting', rubric);

    const createReviewed = async (phaseId: string, topic: string) => {
      const { assignment, proposal } = await testData.createReviewAssignment({
        context,
        phaseId,
      });
      await createProposalReview({
        assignmentId: assignment.id,
        state: ProposalReviewState.SUBMITTED,
        reviewData: { answers: { feasible: 'yes', topic }, rationales: {} },
      });
      return proposal;
    };

    const inReview = await createReviewed('review', 'Parks');
    const inVoting = await createReviewed('voting', 'Roads');

    return {
      instanceId,
      inReview,
      inVoting,
      reviewedProposalIdsByProposalId: new Map([
        [inReview.id, [inReview.id]],
        [inVoting.id, [inVoting.id]],
      ]),
    };
  };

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
      reviewFields: [{ key: 'feasible' }],
    });

    expect(result.reviewsByProposalId.get(submitted.proposal.id)).toEqual([
      { phaseId: 'review', answers: { feasible: 'yes' } },
    ]);
    expect(result.reviewsByProposalId.get(draft.proposal.id)).toEqual([]);
  });

  it('gives every rubric field of every phase when no selection is given', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, inReview, reviewedProposalIdsByProposalId } =
      await createTwoPhaseReviews({ task, onTestFinished });

    const result = await listReviewAnswersForExport({
      processInstanceId: instanceId,
      reviewedProposalIdsByProposalId,
    });

    const summary = summarizePhases(result.phases);
    expect(summary).toContainEqual({
      phaseId: 'review',
      fieldKeys: ['feasible', 'topic'],
    });
    expect(summary).toContainEqual({
      phaseId: 'voting',
      fieldKeys: ['feasible', 'topic'],
    });
    expect(result.reviewsByProposalId.get(inReview.id)).toEqual([
      { phaseId: 'review', answers: { feasible: 'yes', topic: 'Parks' } },
    ]);
  });

  it('matches a field without a phase in every phase whose rubric has it', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, inReview, inVoting, reviewedProposalIdsByProposalId } =
      await createTwoPhaseReviews({ task, onTestFinished });

    const result = await listReviewAnswersForExport({
      processInstanceId: instanceId,
      reviewedProposalIdsByProposalId,
      reviewFields: [{ key: 'topic' }],
    });

    expect(summarizePhases(result.phases)).toEqual([
      { phaseId: 'review', fieldKeys: ['topic'] },
      { phaseId: 'voting', fieldKeys: ['topic'] },
    ]);
    expect(result.reviewsByProposalId.get(inReview.id)).toHaveLength(1);
    expect(result.reviewsByProposalId.get(inVoting.id)).toHaveLength(1);
  });

  it('matches a field with a phase only in that phase, and reads only its reviews', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, inReview, inVoting, reviewedProposalIdsByProposalId } =
      await createTwoPhaseReviews({ task, onTestFinished });

    const result = await listReviewAnswersForExport({
      processInstanceId: instanceId,
      reviewedProposalIdsByProposalId,
      reviewFields: [{ key: 'topic', phaseId: 'voting' }],
    });

    expect(summarizePhases(result.phases)).toEqual([
      { phaseId: 'voting', fieldKeys: ['topic'] },
    ]);
    expect(result.reviewsByProposalId.get(inReview.id)).toEqual([]);
    expect(result.reviewsByProposalId.get(inVoting.id)).toHaveLength(1);
  });

  it('returns no phases and no reviews for a field that no rubric has', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, reviewedProposalIdsByProposalId } =
      await createTwoPhaseReviews({ task, onTestFinished });

    for (const reviewFields of [
      [{ key: 'not-in-any-rubric' }],
      [{ key: 'topic', phaseId: 'not-a-phase' }],
      [{ key: 'topic', phaseId: 'submission' }],
    ]) {
      const result = await listReviewAnswersForExport({
        processInstanceId: instanceId,
        reviewedProposalIdsByProposalId,
        reviewFields,
      });

      expect(result.phases).toEqual([]);
      expect(result.reviewsByProposalId.size).toBe(0);
    }
  });

  it('reads nothing when the selection is empty', async () => {
    // An instance id that does not exist would throw NotFoundError on the
    // first read, so an empty result proves no read ran.
    const result = await listReviewAnswersForExport({
      processInstanceId: randomUUID(),
      reviewedProposalIdsByProposalId: new Map([
        [randomUUID(), [randomUUID()]],
      ]),
      reviewFields: [],
    });

    expect(result.phases).toEqual([]);
    expect(result.reviewsByProposalId.size).toBe(0);
  });
});
