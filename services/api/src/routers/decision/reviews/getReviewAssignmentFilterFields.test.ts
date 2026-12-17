import { TestReviewsDataManager } from '@op/common/testing';
import { ProposalReviewAssignmentStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  REVIEW_PHASE,
  createAnsweredReviewQueue,
} from '../../../test/helpers/reviewAnswerTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/** `fieldKey -> [value, count]` pairs, for compact assertions. */
function countsByField(result: {
  fields: Array<{
    key: string;
    options: Array<{ value: string | number; count: number }>;
  }>;
}) {
  return Object.fromEntries(
    result.fields.map((field) => [
      field.key,
      field.options.map((option) => [option.value, option.count]),
    ]),
  );
}

describe.concurrent('getReviewAssignmentFilterFields', () => {
  it('returns the choice fields of the review form in form order, with labels and a count for every option', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);

    const result = await caller.decision.getReviewAssignmentFilterFields({
      processInstanceId: queue.instanceId,
      phaseId: REVIEW_PHASE,
    });

    expect(result.fields[0]).toEqual({
      key: 'feasible',
      title: 'Feasible',
      multiple: false,
      options: [
        { value: 'yes', label: 'Yes', count: 2 },
        { value: 'no', label: 'No', count: 1 },
      ],
    });
    expect(countsByField(result)).toEqual({
      feasible: [
        ['yes', 2],
        ['no', 1],
      ],
      impact: [
        [1, 1],
        [2, 0],
        [3, 2],
      ],
      themes: [
        ['water', 1],
        ['food', 2],
      ],
    });
  });

  it('counts each field under the selection of every other field but not its own, and agrees with the list total', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);
    const scope = {
      processInstanceId: queue.instanceId,
      phaseId: REVIEW_PHASE,
    };
    const answerFilter = { feasible: ['yes'] };

    const [result, foodList] = await Promise.all([
      caller.decision.getReviewAssignmentFilterFields({
        ...scope,
        answerFilter,
      }),
      caller.decision.listReviewAssignments({
        ...scope,
        answerFilter: { ...answerFilter, themes: ['food'] },
      }),
    ]);

    expect(countsByField(result)).toEqual({
      feasible: [
        ['yes', 2],
        ['no', 1],
      ],
      impact: [
        [1, 1],
        [2, 0],
        [3, 1],
      ],
      themes: [
        ['water', 1],
        ['food', 1],
      ],
    });
    expect(foodList.total).toBe(1);
  });

  it('counts only the assignments in the list scope, such as one status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);

    const result = await caller.decision.getReviewAssignmentFilterFields({
      processInstanceId: queue.instanceId,
      phaseId: REVIEW_PHASE,
      status: ProposalReviewAssignmentStatus.COMPLETED,
    });

    expect(
      result.fields.flatMap((field) => field.options.map((o) => o.count)),
    ).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('returns no fields for a phase with no review form', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment();
    const caller = await createAuthenticatedCaller(created.reviewer.email);

    const result = await caller.decision.getReviewAssignmentFilterFields({
      processInstanceId: created.context.instance.instance.id,
      phaseId: REVIEW_PHASE,
    });

    expect(result).toEqual({ fields: [] });
  });

  it('rejects a field that the review form does not have', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const queue = await createAnsweredReviewQueue(testData);
    const caller = await createAuthenticatedCaller(queue.reviewer.email);

    await expect(
      caller.decision.getReviewAssignmentFilterFields({
        processInstanceId: queue.instanceId,
        phaseId: REVIEW_PHASE,
        answerFilter: { budget: ['yes'] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('rejects a user without review permission', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const created = await testData.createReviewAssignment();
    const authorCaller = await createAuthenticatedCaller(created.author.email);

    await expect(
      authorCaller.decision.getReviewAssignmentFilterFields({
        processInstanceId: created.context.instance.instance.id,
        phaseId: REVIEW_PHASE,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});

describeDecisionAccessTierGating('getReviewAssignmentFilterFields', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestReviewsDataManager(task.id, onTestFinished);
      const context = await testData.createContext();

      await expectFailsAccessTierGate(
        (await callers.noJwt()).decision.getReviewAssignmentFilterFields({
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

      await expectFailsAccessTierGate(
        (await callers.anonJwt()).decision.getReviewAssignmentFilterFields({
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

      await expectFailsAccessTierGate(
        (await callers.userJwt()).decision.getReviewAssignmentFilterFields({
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

      const result = await caller.decision.getReviewAssignmentFilterFields({
        processInstanceId: context.instance.instance.id,
        phaseId: REVIEW_PHASE,
      });
      expect(result.fields).toBeDefined();
    },
  ),
});
