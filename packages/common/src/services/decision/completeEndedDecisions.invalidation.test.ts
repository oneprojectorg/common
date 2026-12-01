import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProcessStatus, processInstances, processPhases } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import { completeEndedDecisions } from './completeEndedDecisions';
import { listPhases, phaseIdOf } from './phaseHelpers';

let cacheDown = false;

vi.mock('@op/cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@op/cache')>();
  return {
    ...actual,
    invalidate: vi.fn(async () => {
      if (cacheDown) {
        throw new Error('cache down');
      }
    }),
    invalidateMultiple: vi.fn(async () => {
      if (cacheDown) {
        throw new Error('cache down');
      }
    }),
  };
});

describe('completeEndedDecisions cache invalidation', () => {
  it('given a cache that is down, then a completed decision is not reported as failed', async ({
    task,
    onTestFinished,
  }) => {
    onTestFinished(() => {
      cacheDown = false;
    });
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;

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
    await db
      .update(processPhases)
      .set({
        data: {
          ...finalRow.data,
          endDate: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        },
      })
      .where(eq(processPhases.id, finalRow.id));

    cacheDown = true;
    const result = await completeEndedDecisions();

    expect(result.completed).toBeGreaterThanOrEqual(1);
    expect(
      result.errors.filter((e) => e.processInstanceId === instanceId),
    ).toEqual([]);
    const instance = await db.query.processInstances.findFirst({
      where: { id: instanceId },
      columns: { status: true },
    });
    expect(instance?.status).toBe(ProcessStatus.COMPLETED);
  });
});
