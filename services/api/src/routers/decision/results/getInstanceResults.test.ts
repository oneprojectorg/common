import {
  TestDecisionsDataManager,
  schemaWithoutPipeline,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  decisionProcessResultSelections,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import { createGatingCallers } from '../../../test/helpers/gating/callers';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
} from '../../../test/helpers/gating/decision';
import { seedBallot } from '../../../test/helpers/voteTestUtils';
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

// Submission passes all proposals to review; review's zero-limit pipeline
// strands them, leaving 'final' awaiting manual selection (which mints the
// decision_process_results row that getInstanceResults reads).
const schemaWithZeroSelectingReview = {
  ...schemaWithoutPipeline,
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        advancement: { method: 'manual' as const, needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    {
      id: 'review',
      name: 'Review',
      rules: { advancement: { method: 'manual' as const } },
      selectionPipeline: {
        version: '1.0.0',
        blocks: [{ id: 'zero', type: 'limit', count: 0 }],
      },
    },
    { id: 'final', name: 'Final', rules: {} },
  ],
};

async function createInstanceWithSelectedProposal(
  testData: TestDecisionsDataManager,
  taskId: string,
) {
  const setup = await testData.createDecisionSetup({
    processSchema: schemaWithZeroSelectingReview,
    instanceCount: 1,
    status: ProcessStatus.PUBLISHED,
  });
  const instanceId = setup.instance.instance.id;
  const caller = await createAuthenticatedCaller(setup.userEmail);

  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: instanceId,
    proposalData: {
      title: `Selected Proposal ${taskId}`,
      description: '<p>This is <strong>rich</strong> content</p>',
    },
    status: ProposalStatus.APPROVED,
  });

  await caller.decision.transitionFromPhase({ instanceId });
  await caller.decision.transitionFromPhase({ instanceId });
  await caller.decision.submitManualSelection({
    processInstanceId: instanceId,
    proposalIds: [proposal.id],
  });

  return { setup, instanceId, proposal, caller };
}

describe.concurrent('getInstanceResults', () => {
  it('returns previewText on result items so the results page can render card excerpts', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, instanceId } = await createInstanceWithSelectedProposal(
      testData,
      task.id,
    );

    const result = await caller.decision.getInstanceResults({
      instanceId,
    });

    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    // The legacy encoder must pass previewText through — list-shaped reads no
    // longer ship documentContent, so stripping it blanks every results card.
    expect(item?.previewText).toBe('This is rich content');
    expect(item?.documentContent).toBeUndefined();
  });

  it('orders the selected proposals by descending vote count across pages', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      processSchema: schemaWithZeroSelectingReview,
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;
    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Expected order: high=3, mid=2, tieFirst=1, tieSecond=1, zero=0.
    const [zero, tieSecond, tieFirst, mid, high] = await Promise.all(
      ['Zero', 'Tie second', 'Tie first', 'Mid', 'High'].map((title) =>
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId: instanceId,
          proposalData: { title: `${title} ${task.id}` },
          status: ProposalStatus.APPROVED,
        }),
      ),
    );
    if (!zero || !tieSecond || !tieFirst || !mid || !high) {
      throw new Error('Failed to seed proposals');
    }

    await caller.decision.transitionFromPhase({ instanceId });
    await caller.decision.transitionFromPhase({ instanceId });
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [zero.id, tieSecond.id, tieFirst.id, mid.id, high.id],
    });

    // Selection ids are random, and no row references them. Pin them so id
    // order differs from vote order, and so the tie breaks tieFirst first.
    const selectionIds = Array.from({ length: 5 }, () => randomUUID()).sort();
    await Promise.all(
      [zero, tieFirst, tieSecond, mid, high].map((proposal, index) =>
        db
          .update(decisionProcessResultSelections)
          .set({ id: selectionIds[index] })
          .where(eq(decisionProcessResultSelections.proposalId, proposal.id)),
      ),
    );

    const ballots = [
      [high.id],
      [high.id, mid.id, tieFirst.id],
      [high.id, mid.id, tieSecond.id],
    ];
    await Promise.all(
      ballots.map(async (proposalIds) => {
        const voter = await testData.createMemberUser({
          organization: setup.organization,
          instanceProfileIds: [setup.instance.profileId],
        });
        await seedBallot({
          processInstanceId: instanceId,
          voterProfileId: voter.profileId,
          proposalIds,
        });
      }),
    );

    // The page boundary falls between the two tied proposals.
    const firstPage = await caller.decision.getInstanceResults({
      instanceId,
      limit: 3,
    });
    expect(
      firstPage.items.map(({ id, voteCount }) => ({ id, voteCount })),
    ).toEqual([
      { id: high.id, voteCount: 3 },
      { id: mid.id, voteCount: 2 },
      { id: tieFirst.id, voteCount: 1 },
    ]);
    expect(firstPage.next).not.toBeNull();

    const secondPage = await caller.decision.getInstanceResults({
      instanceId,
      limit: 3,
      cursor: firstPage.next,
    });
    expect(
      secondPage.items.map(({ id, voteCount }) => ({ id, voteCount })),
    ).toEqual([
      { id: tieSecond.id, voteCount: 1 },
      { id: zero.id, voteCount: 0 },
    ]);
    expect(secondPage.next).toBeNull();
  });

  it('rejects a stale or malformed cursor as invalid input', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, instanceId } = await createInstanceWithSelectedProposal(
      testData,
      task.id,
    );
    const staleCursor = Buffer.from(
      JSON.stringify({ selectionRank: 0, id: randomUUID() }),
    ).toString('base64');

    await expect(
      caller.decision.getInstanceResults({ instanceId, cursor: staleCursor }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      caller.decision.getInstanceResults({
        instanceId,
        cursor: 'not-a-cursor',
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('returns the selected proposals to a no-JWT visitor on a public decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, proposal } =
      await createInstanceWithSelectedProposal(testData, task.id);

    await testData.makeDecisionPublic(setup.instance.profileId);

    const publicCaller = createCaller(await createTestContextWithSession(null));
    const result = await publicCaller.decision.getInstanceResults({
      instanceId,
    });

    expect(result.items.map((item) => item.id)).toEqual([proposal.id]);
  });

  it('returns the selected proposals to a logged-in user outside the network on a public decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, proposal } =
      await createInstanceWithSelectedProposal(testData, task.id);

    await testData.makeDecisionPublic(setup.instance.profileId);

    const caller = await createGatingCallers(onTestFinished).userJwt();
    const result = await caller.decision.getInstanceResults({ instanceId });

    expect(result.items.map((item) => item.id)).toEqual([proposal.id]);
  });

  it('returns the selected proposals to an anonymous session on a public decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, proposal } =
      await createInstanceWithSelectedProposal(testData, task.id);

    await testData.makeDecisionPublic(setup.instance.profileId);

    const caller = await createGatingCallers(onTestFinished).anonJwt();
    const result = await caller.decision.getInstanceResults({ instanceId });

    expect(result.items.map((item) => item.id)).toEqual([proposal.id]);
  });
});

describeDecisionAccessTierGating('getInstanceResults', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate and denies them on a non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.noJwt();

      await expect(
        caller.decision.getInstanceResults({
          instanceId: instance.instance.id,
        }),
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate and denies them on a non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.anonJwt();

      await expect(
        caller.decision.getInstanceResults({
          instanceId: instance.instance.id,
        }),
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate and denies them on a non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.userJwt();

      await expect(
        caller.decision.getInstanceResults({
          instanceId: instance.instance.id,
        }),
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.networkJwt(setup.userEmail);

      await expect(
        caller.decision.getInstanceResults({
          instanceId: instance.instance.id,
        }),
      ).rejects.toMatchObject({
        cause: { name: 'NotFoundError' },
      });
    },
  ),
});
