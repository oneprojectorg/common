import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  processInstances,
  processPhases,
} from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import { completeEndedDecisions } from './completeEndedDecisions';
import * as decisionCache from './decisionCache';
import * as hasPendingSelectionModule from './hasPendingSelection';
import * as lockProcessInstanceModule from './lockProcessInstance';
import { listPhases, phaseIdOf } from './phaseHelpers';

// These tests exercise the sweep's fault paths. The integration project runs
// with `isolate: false`, so a module-level `vi.mock` would leak into every
// other file in the worker — each test installs `vi.spyOn` patches instead
// and restores them when it finishes. Two rules keep the global sweep
// deterministic on the shared database:
// - each fixture carries a real selection hold (no pipeline, one submitted
//   candidate), so sweeps in other workers defer it;
// - the pending-selection spy reads everything except this test's instance
//   as held, so the sweep here never steals another test's completion.
const HELD_SCHEMA = (id: string, name: string) => ({
  id,
  version: '1.0.0',
  name,
  phases: [
    {
      id: 'initial',
      name: 'Initial Phase',
      rules: {
        proposals: { submit: true },
        advancement: { method: 'manual' },
      },
    },
    {
      id: 'final',
      name: 'Final Phase',
      rules: { advancement: { method: 'manual' } },
    },
  ],
});

const makeHeldEndedDecision = async (
  testData: TestDecisionsDataManager,
  schemaId: string,
  schemaName: string,
) => {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: HELD_SCHEMA(schemaId, schemaName),
  });
  const instanceId = setup.instance.instance.id;

  await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: instanceId,
    proposalData: { title: 'Holding candidate' },
    status: ProposalStatus.SUBMITTED,
  });

  const advanced = await testData.advancePhase({
    instanceId,
    fromPhaseId: 'initial',
    toPhaseId: 'final',
  });
  expect(advanced).toMatchObject({ conflict: false });

  const rows = await listPhases({ db, processInstanceId: instanceId });
  const finalRow = rows.find((row) => phaseIdOf(row) === 'final');
  if (!finalRow) {
    throw new Error(`Final phase row not found on instance ${instanceId}`);
  }
  return { instanceId, finalRow };
};

const endPhase = (finalRow: { id: string; data: Record<string, unknown> }) =>
  db
    .update(processPhases)
    .set({
      data: {
        ...finalRow.data,
        endDate: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      },
    })
    .where(eq(processPhases.id, finalRow.id));

const readStatus = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { status: true },
  });
  return instance?.status;
};

const releaseHoldForOnly = (instanceId: string) =>
  vi
    .spyOn(hasPendingSelectionModule, 'hasPendingSelection')
    .mockImplementation(async (args) => args.instanceId !== instanceId);

describe('completeEndedDecisions fault paths', () => {
  it('given a cache that is down, then a completed decision is not reported as failed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, finalRow } = await makeHeldEndedDecision(
      testData,
      'cache-invalidation',
      'Cache Invalidation',
    );

    const invalidateSpy = vi
      .spyOn(decisionCache, 'invalidateDecisionInstance')
      .mockRejectedValue(new Error('cache down'));
    const holdSpy = releaseHoldForOnly(instanceId);
    onTestFinished(() => {
      invalidateSpy.mockRestore();
      holdSpy.mockRestore();
    });
    await endPhase(finalRow);

    const result = await completeEndedDecisions();

    expect(invalidateSpy).toHaveBeenCalledWith(instanceId);
    expect(result.completed).toBeGreaterThanOrEqual(1);
    expect(
      result.errors.filter((e) => e.processInstanceId === instanceId),
    ).toEqual([]);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a completion that throws, then the sweep reports it failed and continues', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, finalRow } = await makeHeldEndedDecision(
      testData,
      'failure-accounting',
      'Failure Accounting',
    );

    const original = lockProcessInstanceModule.lockProcessInstance;
    const lockSpy = vi
      .spyOn(lockProcessInstanceModule, 'lockProcessInstance')
      .mockImplementation(async (args) => {
        if (args.instanceId === instanceId) {
          throw new Error('Simulated lock failure');
        }
        return original(args);
      });
    onTestFinished(() => {
      lockSpy.mockRestore();
    });
    await endPhase(finalRow);

    const result = await completeEndedDecisions();

    expect(result.failed).toBeGreaterThanOrEqual(1);
    expect(result.errors).toContainEqual({
      processInstanceId: instanceId,
      error: 'Simulated lock failure',
    });
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });
});
