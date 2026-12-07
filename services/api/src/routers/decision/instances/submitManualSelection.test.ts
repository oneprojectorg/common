import { getProposalsForPhase } from '@op/common';
import {
  TestDecisionsDataManager,
  schemaWithoutPipeline,
} from '@op/common/testing';
import { db, desc, eq, inArray } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  decisionProcessResultSelections,
  decisionProcessResults,
  decisionTransitionProposals,
  proposals,
  stateTransitionHistory,
} from '@op/db/schema';
import { event } from '@op/events';
import { type MockInstance, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { appRouter } from '../..';
import type { decisionSchemaDefinitionEncoder } from '../../../encoders/decision';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

type DecisionSchemaDefinition = z.infer<typeof decisionSchemaDefinitionEncoder>;

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

async function seedInstance(
  testData: TestDecisionsDataManager,
  processSchema: DecisionSchemaDefinition = schemaWithoutPipeline,
) {
  const setup = await testData.createDecisionSetup({
    processSchema,
    instanceCount: 1,
    status: ProcessStatus.PUBLISHED,
  });
  const instance = setup.instance;
  const caller = await createAuthenticatedCaller(setup.userEmail);
  return {
    instanceId: instance.instance.id,
    userEmail: setup.userEmail,
    caller,
  };
}

describe.concurrent('submitManualSelection', () => {
  it('stamps the existing phase transition with manual-selection audit and attaches the selected proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail, caller } = await seedInstance(testData);

    const [p1, p2] = await Promise.all([
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 1 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 2 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
    ]);

    // Empty auto-transition into 'review' — simulate by clearing the join rows
    // the happy-path transition writes when there is no selection pipeline.
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    const [existingTransition] = await db
      .select({ id: stateTransitionHistory.id })
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    if (!existingTransition) {
      throw new Error('Expected stateTransitionHistory row to exist');
    }

    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [p1.id, p2.id],
    });

    // UPDATE-in-place: the transition row must be the same one already present.
    const [historyRow, ...extraHistoryRows] = await db
      .select()
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));
    expect(extraHistoryRows).toHaveLength(0);
    if (!historyRow) {
      throw new Error('Expected exactly one history row');
    }
    expect(historyRow.id).toBe(existingTransition.id);
    expect(historyRow.fromStateId).toBe('submission');
    expect(historyRow.toStateId).toBe('review');
    expect(historyRow.transitionData).toMatchObject({
      manualSelection: {
        byProfileId: expect.any(String),
        at: expect.any(String),
      },
    });

    // Join rows must point at the existing transition, one per selected proposal.
    const attached = await db
      .select()
      .from(decisionTransitionProposals)
      .where(
        eq(
          decisionTransitionProposals.transitionHistoryId,
          existingTransition.id,
        ),
      );
    expect(attached).toHaveLength(2);
    expect(new Set(attached.map((r) => r.proposalId))).toEqual(
      new Set([p1.id, p2.id]),
    );
  });

  it('confirms an empty selection, advancing nothing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, caller } = await seedInstance(testData);

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [],
    });

    const [historyRow] = await db
      .select()
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));
    expect(historyRow?.selectionConfirmedAt).not.toBeNull();
    expect(historyRow?.transitionData).toMatchObject({
      manualSelection: { at: expect.any(String) },
    });
    const attached = await db
      .select()
      .from(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    expect(attached).toEqual([]);
  });

  it('rejects a proposal that is not in the candidate set', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail, caller } = await seedInstance(testData);

    // Submit a real proposal so a candidate exists.
    await testData.createProposal({
      userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Real ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    // Simulate the empty-advance scenario so the instance is awaiting manual
    // selection (otherwise the pipeline-attached transition makes the state
    // 'not-applicable').
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    // A random valid-looking UUID that is NOT a candidate.
    const bogusId = '00000000-0000-4000-8000-000000000abc';

    await expect(
      caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [bogusId],
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ValidationError',
        message: expect.stringContaining('not an eligible'),
      },
    });
  });

  it('rejects callers without admin access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail } = await seedInstance(testData);

    const proposal = await testData.createProposal({
      userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Proposal ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });

    const outsiderSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });
    const outsiderCaller = await createAuthenticatedCaller(
      outsiderSetup.userEmail,
    );

    await expect(
      outsiderCaller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('rejects a second submission after the selection has been confirmed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail, caller } = await seedInstance(testData);

    const [p1, p2] = await Promise.all([
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 1 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 2 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
    ]);

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [p1.id],
    });

    await expect(
      caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [p2.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });

    // Phase still reflects the original selection.
    const phaseProposals = await getProposalsForPhase({
      instanceId,
      phaseId: 'review',
    });
    expect(phaseProposals.map((p) => p.id)).toEqual([p1.id]);
  });

  it('rejects when a newer stateTransitionHistory row exists with toStateId !== currentStateId', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail, caller } = await seedInstance(testData);

    const proposal = await testData.createProposal({
      userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Proposal ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    // First submission succeeds for phase 'review'.
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });

    // Insert a newer transition row whose toStateId doesn't match the
    // instance's currentStateId. This is NOT a real phase advance (which
    // would also move currentStateId) — it simulates the case where the
    // "latest" stateTransitionHistory row drifts away from currentStateId.
    // The service's `latestRow.toStateId === currentStateId` guard must
    // reject amendments in this shape.
    await db.insert(stateTransitionHistory).values({
      processInstanceId: instanceId,
      fromStateId: 'review',
      toStateId: 'final',
    });

    await expect(
      caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
  });

  it('serializes two concurrent submissions with no duplicate rows', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail, caller } = await seedInstance(testData);

    const [p1, p2] = await Promise.all([
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 1 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 2 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
    ]);

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    // Fire two submissions concurrently — the row lock must serialize them,
    // so exactly one succeeds and the other rejects with CONFLICT.
    const results = await Promise.allSettled([
      caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [p1.id],
      }),
      caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [p2.id],
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const [rejectedResult] = rejected;
    if (!rejectedResult || rejectedResult.status !== 'rejected') {
      throw new Error('Expected a rejected result');
    }
    expect(rejectedResult.reason).toMatchObject({
      cause: { name: 'ConflictError' },
    });

    // One transition row, one attached set — the winner's selection.
    const [historyRow, ...extraHistoryRows] = await db
      .select()
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));
    expect(extraHistoryRows).toHaveLength(0);
    if (!historyRow) {
      throw new Error('Expected exactly one history row');
    }

    const attached = await db
      .select({ proposalId: decisionTransitionProposals.proposalId })
      .from(decisionTransitionProposals)
      .where(
        eq(decisionTransitionProposals.transitionHistoryId, historyRow.id),
      );
    const attachedIds = attached.map((r) => r.proposalId);
    expect([[p1.id], [p2.id]]).toContainEqual(attachedIds);
  });

  it('serializes submitManualSelection against a concurrent advancePhase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    // Schema with an extra 'final' phase so advancePhase can move past 'review'.
    const schemaWithFinal = {
      ...schemaWithoutPipeline,
      phases: [
        { id: 'submission', name: 'Submission', rules: {} },
        { id: 'review', name: 'Review', rules: {} },
        { id: 'final', name: 'Final', rules: {} },
      ],
    };
    const { instanceId, userEmail, caller } = await seedInstance(
      testData,
      schemaWithFinal,
    );

    const proposal = await testData.createProposal({
      userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Proposal ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

    // Put the instance in the "awaiting manual selection" state: the
    // inbound transition to 'review' exists but has zero attached proposals.
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    // Fire both operations concurrently. Whoever acquires the
    // `SELECT processInstances ... FOR UPDATE` lock first wins:
    //   * submit wins → its proposals are attached to transition(→review),
    //     advance then runs its pipeline over that populated pool and
    //     advances to 'final' with those proposals.
    //   * advance wins → currentStateId moves to 'final' with 0 proposals;
    //     submit sees currentStateId drifted and rejects with ConflictError.
    const [submitResult, advanceResult] = await Promise.allSettled([
      caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [proposal.id],
      }),
      testData.advancePhase({
        instanceId,
        fromPhaseId: 'review',
        toPhaseId: 'final',
      }),
    ]);

    if (submitResult.status === 'fulfilled') {
      // Submit won the lock. Advance should also have succeeded, with
      // the manually selected proposal flowing into 'final'.
      expect(advanceResult.status).toBe('fulfilled');
      const finalProposals = await getProposalsForPhase({
        instanceId,
        phaseId: 'final',
      });
      expect(finalProposals.map((p) => p.id)).toEqual([proposal.id]);
    } else {
      // Advance won the lock. Submit must reject — either ConflictError
      // (if submit's outer snapshot predates advance and detects drift)
      // or ValidationError (if submit's outer snapshot post-dates advance
      // and the candidate pool for the new inbound transition is empty).
      // Both outcomes prevent silent divergence.
      expect(submitResult.status).toBe('rejected');
      expect(submitResult.reason).toMatchObject({
        cause: {
          name: expect.stringMatching(/^(ConflictError|ValidationError)$/),
        },
      });
      expect(advanceResult.status).toBe('fulfilled');
    }
  });

  it(
    'appends a new decision_process_results row when manual selection lands on the final phase',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      // submission carries an explicit pass-all pipeline so every submitted
      // proposal flows into review's inbound attachment snapshot. review's
      // zero-limit pipeline then strands all proposals, leaving 'final'
      // awaiting manual selection.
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
      const { instanceId, userEmail, caller } = await seedInstance(
        testData,
        schemaWithZeroSelectingReview,
      );

      // Submit proposals sequentially, mirroring real users (one at a time).
      // Concurrent Promise.all here was racy in CI: the helper's INSERT(DRAFT)
      // and UPDATE(APPROVED) run in separate transactions, and overlapping
      // checkouts could leave the sub→review pass-all read seeing only one.
      const p1 = await testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 1 ${task.id}` },
        status: ProposalStatus.APPROVED,
      });
      const p2 = await testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 2 ${task.id}` },
        status: ProposalStatus.APPROVED,
      });

      // sub → review: the submission phase's pass-all pipeline attaches both
      // proposals to the inbound transition snapshot.
      await caller.decision.transitionFromPhase({ instanceId });

      // review → final: review's limit:0 pipeline strands every proposal,
      // leaving final awaiting manual selection. processResults fires via the
      // post-advance hook, writing an initial row with selectedCount = 0.
      await caller.decision.transitionFromPhase({ instanceId });

      const initialResults = await db
        .select()
        .from(decisionProcessResults)
        .where(eq(decisionProcessResults.processInstanceId, instanceId));
      expect(initialResults).toHaveLength(1);
      const initialResult = initialResults[0];
      if (!initialResult) {
        throw new Error('Expected an initial decision_process_results row');
      }
      expect(initialResult.selectedCount).toBe(0);

      const mockSend = event.send as unknown as MockInstance;

      const resultNotifications = {
        selected: `Selected copy ${task.id}`,
        notSelected: `Not selected copy ${task.id}`,
      };

      await caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [p1.id, p2.id],
        resultNotifications,
      });

      const allResults = await db
        .select()
        .from(decisionProcessResults)
        .where(eq(decisionProcessResults.processInstanceId, instanceId))
        .orderBy(desc(decisionProcessResults.executedAt));
      expect(allResults).toHaveLength(2);
      const latestResult = allResults[0];
      const earlierResult = allResults[1];
      if (!latestResult || !earlierResult) {
        throw new Error('Expected two decision_process_results rows');
      }
      expect(earlierResult.id).toBe(initialResult.id);
      expect(earlierResult.selectedCount).toBe(0);
      expect(latestResult.id).not.toBe(initialResult.id);
      expect(latestResult.selectedCount).toBe(2);
      expect(latestResult.success).toBe(true);

      const selections = await db
        .select({ proposalId: decisionProcessResultSelections.proposalId })
        .from(decisionProcessResultSelections)
        .where(
          eq(decisionProcessResultSelections.processResultId, latestResult.id),
        );
      expect(new Set(selections.map((s) => s.proposalId))).toEqual(
        new Set([p1.id, p2.id]),
      );

      // Regression: processResults must not mutate proposals.status — the
      // selections table is the source of truth for advancement.
      const proposalRows = await db
        .select({ id: proposals.id, status: proposals.status })
        .from(proposals)
        .where(inArray(proposals.id, [p1.id, p2.id]));
      expect(proposalRows).toHaveLength(2);
      for (const row of proposalRows) {
        expect(row.status).toBe(ProposalStatus.APPROVED);
      }

      const [latestTransition] = await db
        .select({
          id: stateTransitionHistory.id,
          transitionData: stateTransitionHistory.transitionData,
        })
        .from(stateTransitionHistory)
        .where(eq(stateTransitionHistory.processInstanceId, instanceId))
        .orderBy(desc(stateTransitionHistory.transitionedAt))
        .limit(1);
      expect(latestTransition?.transitionData).toMatchObject({
        manualSelection: { resultNotifications },
      });

      // The announcement addresses both rows by id, and both ids resolve.
      // Filtered by instance: the mock is shared across this concurrent file.
      const notifiedCalls = mockSend.mock.calls.filter(
        (call: unknown[]) =>
          (call[0] as { name: string; data: { processInstanceId: string } })
            .name === 'decision/results-notified' &&
          (call[0] as { data: { processInstanceId: string } }).data
            .processInstanceId === instanceId,
      );
      expect(notifiedCalls).toHaveLength(1);
      expect(notifiedCalls[0]![0]).toMatchObject({
        name: 'decision/results-notified',
        data: {
          processInstanceId: instanceId,
          processResultId: latestResult.id,
          transitionHistoryId: latestTransition?.id,
          previousPhaseId: 'review',
        },
      });
    },
  );

  it(
    'publishes without announcing when no author copy is composed',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId, userEmail, caller } = await seedInstance(testData);

      const proposal = await testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      });

      await testData.advancePhase({
        instanceId,
        fromPhaseId: 'submission',
        toPhaseId: 'review',
      });
      await db
        .delete(decisionTransitionProposals)
        .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
      await db
        .update(stateTransitionHistory)
        .set({ selectionConfirmedAt: null })
        .where(eq(stateTransitionHistory.processInstanceId, instanceId));

      const mockSend = event.send as unknown as MockInstance;

      // `review` is the last phase of the default schema, so this publishes
      // results — the review-selection flow reaches the same code path without
      // composing any copy, and must stay able to.
      await caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [proposal.id],
      });

      // Both halves of the name: it published...
      const resultRows = await db
        .select()
        .from(decisionProcessResults)
        .where(eq(decisionProcessResults.processInstanceId, instanceId));
      expect(resultRows).toHaveLength(1);
      expect(resultRows[0]?.selectedCount).toBe(1);
      expect(resultRows[0]?.success).toBe(true);

      // ...and announced nothing. Filtered by instance, not cleared: the mock is
      // shared across this concurrent file, so another test's event must not be
      // able to falsify this and a `mockClear` here must not eat theirs.
      const notifiedCalls = mockSend.mock.calls.filter(
        (call: unknown[]) =>
          (call[0] as { name: string; data: { processInstanceId: string } })
            .name === 'decision/results-notified' &&
          (call[0] as { data: { processInstanceId: string } }).data
            .processInstanceId === instanceId,
      );
      expect(notifiedCalls).toHaveLength(0);
    },
  );

  it('stores the awarded amount on each selection row', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail, caller } = await seedInstance(testData);

    const [p1, p2] = await Promise.all([
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 1 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 2 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
    ]);

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    // `review` is the last phase of the default schema, so this publishes.
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [p1.id, p2.id],
      allocations: [
        { proposalId: p1.id, amount: 1500 },
        { proposalId: p2.id, amount: 250.75 },
      ],
    });

    const [latestResult] = await db
      .select({ id: decisionProcessResults.id })
      .from(decisionProcessResults)
      .where(eq(decisionProcessResults.processInstanceId, instanceId))
      .orderBy(desc(decisionProcessResults.executedAt))
      .limit(1);
    if (!latestResult) {
      throw new Error('Expected a decision_process_results row');
    }

    const selections = await db
      .select({
        proposalId: decisionProcessResultSelections.proposalId,
        allocated: decisionProcessResultSelections.allocated,
      })
      .from(decisionProcessResultSelections)
      .where(
        eq(decisionProcessResultSelections.processResultId, latestResult.id),
      );
    const allocatedByProposalId = new Map(
      selections.map((s) => [s.proposalId, Number(s.allocated)]),
    );
    expect(allocatedByProposalId).toEqual(
      new Map([
        [p1.id, 1500],
        [p2.id, 250.75],
      ]),
    );
  });

  it('stores an award of zero as zero and refuses a negative one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, userEmail, caller } = await seedInstance(testData);

    const [p1, p2] = await Promise.all([
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 1 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
      testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal 2 ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
    ]);

    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    await db
      .delete(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
    await db
      .update(stateTransitionHistory)
      .set({ selectionConfirmedAt: null })
      .where(eq(stateTransitionHistory.processInstanceId, instanceId));

    await expect(
      caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [p1.id, p2.id],
        allocations: [
          { proposalId: p1.id, amount: -1 },
          { proposalId: p2.id, amount: 500 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [p1.id, p2.id],
      allocations: [
        { proposalId: p1.id, amount: 0 },
        { proposalId: p2.id, amount: 500 },
      ],
    });

    const selections = await db
      .select({
        proposalId: decisionProcessResultSelections.proposalId,
        allocated: decisionProcessResultSelections.allocated,
      })
      .from(decisionProcessResultSelections)
      .innerJoin(
        decisionProcessResults,
        eq(
          decisionProcessResultSelections.processResultId,
          decisionProcessResults.id,
        ),
      )
      .where(eq(decisionProcessResults.processInstanceId, instanceId));
    // Null would mean "no award"; a free winner is awarded 0.
    const zero = selections.find((s) => s.proposalId === p1.id);
    expect(zero?.allocated).not.toBeNull();
    expect(Number(zero?.allocated)).toBe(0);
    expect(
      Number(selections.find((s) => s.proposalId === p2.id)?.allocated),
    ).toBe(500);
  });

  it.for([
    {
      payload: 'awarded amounts',
      payloadFor: (proposalId: string) => ({
        allocations: [{ proposalId, amount: 500 }],
      }),
      message: 'only awarded when confirming the final phase',
    },
  ])(
    'rejects $payload on a phase that publishes nothing',
    async ({ payloadFor, message }, { task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const schemaWithTrailingPhase = {
        ...schemaWithoutPipeline,
        phases: [
          { id: 'submission', name: 'Submission', rules: {} },
          { id: 'review', name: 'Review', rules: {} },
          { id: 'final', name: 'Final', rules: {} },
        ],
      };
      const { instanceId, userEmail, caller } = await seedInstance(
        testData,
        schemaWithTrailingPhase,
      );

      const proposal = await testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      });

      await testData.advancePhase({
        instanceId,
        fromPhaseId: 'submission',
        toPhaseId: 'review',
      });
      await db
        .delete(decisionTransitionProposals)
        .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
      await db
        .update(stateTransitionHistory)
        .set({ selectionConfirmedAt: null })
        .where(eq(stateTransitionHistory.processInstanceId, instanceId));

      await expect(
        caller.decision.submitManualSelection({
          processInstanceId: instanceId,
          proposalIds: [proposal.id],
          ...payloadFor(proposal.id),
        }),
        // Pinned to the message: four other guards on this path also throw
        // ValidationError, so the name alone proves nothing.
      ).rejects.toMatchObject({
        cause: {
          name: 'ValidationError',
          message: expect.stringContaining(message),
        },
      });
    },
  );

  it(
    'dispatches a manualSelectionsConfirmed event after a successful manual selection',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId, userEmail, caller } = await seedInstance(testData);

      const proposal = await testData.createProposal({
        userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      });

      // Put the instance in the "awaiting manual selection" state: the inbound
      // transition into `review` exists but has zero attached proposals.
      await testData.advancePhase({
        instanceId,
        fromPhaseId: 'submission',
        toPhaseId: 'review',
      });
      await db
        .delete(decisionTransitionProposals)
        .where(eq(decisionTransitionProposals.processInstanceId, instanceId));
      await db
        .update(stateTransitionHistory)
        .set({ selectionConfirmedAt: null })
        .where(eq(stateTransitionHistory.processInstanceId, instanceId));

      const mockSend = event.send as unknown as MockInstance;

      await caller.decision.submitManualSelection({
        processInstanceId: instanceId,
        proposalIds: [proposal.id],
      });

      const selectionsCalls = mockSend.mock.calls.filter(
        (call: unknown[]) =>
          (call[0] as { name: string; data: { processInstanceId: string } })
            .name === 'decision/manual-selections-confirmed' &&
          (call[0] as { data: { processInstanceId: string } }).data
            .processInstanceId === instanceId,
      );
      expect(selectionsCalls).toHaveLength(1);
      expect(selectionsCalls[0]![0]).toMatchObject({
        name: 'decision/manual-selections-confirmed',
        data: {
          processInstanceId: instanceId,
          fromPhaseId: 'submission',
          toPhaseId: 'review',
        },
      });

      // Only `onPhaseAdvanced` emits this, and nothing here calls it.
      const transitionCalls = mockSend.mock.calls.filter(
        (call: unknown[]) =>
          (call[0] as { name: string; data: { processInstanceId: string } })
            .name === 'decision/phase-transitioned' &&
          (call[0] as { data: { processInstanceId: string } }).data
            .processInstanceId === instanceId,
      );
      expect(transitionCalls).toHaveLength(0);
    },
  );
});

describeDecisionAccessTierGating('submitManualSelection', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.submitManualSelection({
          processInstanceId: instance.instance.id,
          proposalIds: [crypto.randomUUID()],
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.submitManualSelection({
          processInstanceId: instance.instance.id,
          proposalIds: [crypto.randomUUID()],
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.submitManualSelection({
          processInstanceId: instance.instance.id,
          proposalIds: [crypto.randomUUID()],
        }),
      );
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
        caller.decision.submitManualSelection({
          processInstanceId: instance.instance.id,
          proposalIds: [crypto.randomUUID()],
        }),
      ).rejects.not.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),
});
