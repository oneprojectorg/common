import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq, inArray } from '@op/db/client';
import {
  ProcessStatus,
  processInstances,
  processPhases,
  profiles,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { completeEndedDecisions } from './completeEndedDecisions';
import { listPhases, phaseIdOf } from './phaseHelpers';
import { getInstancePhases } from './schemas/instanceData';
import { updateDecisionInstance } from './updateDecisionInstance';

const PAST = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
const FUTURE = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

const readStatus = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { status: true },
  });
  if (!instance) {
    throw new Error(`Instance ${instanceId} not found`);
  }
  return instance.status;
};

/** Rewrites one phase row's end date; `undefined` clears it. */
const setPhaseEndDate = async (
  instanceId: string,
  phaseId: string,
  endDate: string | undefined,
) => {
  const rows = await listPhases({ db, processInstanceId: instanceId });
  const row = rows.find((phase) => phaseIdOf(phase) === phaseId);
  if (!row) {
    throw new Error(`Phase ${phaseId} not found on instance ${instanceId}`);
  }
  const { endDate: _endDate, ...data } = row.data;
  await db
    .update(processPhases)
    .set({ data: endDate === undefined ? data : { ...data, endDate } })
    .where(eq(processPhases.id, row.id));
};

/**
 * Turns an instance into a legacy one: phases live only in instanceData, with
 * the given end dates, and no phase rows exist. The phase profiles go too
 * (they cascade to the rows), as neither existed before phases became rows.
 */
const makeLegacyInstance = async (
  instanceId: string,
  endDates: Record<string, string>,
) => {
  const record = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true },
  });
  if (
    !record ||
    typeof record.instanceData !== 'object' ||
    record.instanceData === null
  ) {
    throw new Error(`Instance ${instanceId} has no instance data`);
  }

  const phases = getInstancePhases(record.instanceData).map((phase) => {
    const endDate = endDates[phase.phaseId];
    return endDate ? { ...phase, endDate } : phase;
  });

  const rows = await listPhases({ db, processInstanceId: instanceId });
  await db.delete(profiles).where(
    inArray(
      profiles.id,
      rows.map((row) => row.profileId),
    ),
  );
  await db
    .update(processInstances)
    .set({ instanceData: { ...record.instanceData, phases } })
    .where(eq(processInstances.id, instanceId));
};

describe.concurrent('completeEndedDecisions', () => {
  it('given a published decision in its ended last phase, then the sweep completes it and a second run is a no-op', async ({
    task,
    onTestFinished,
  }) => {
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
    await setPhaseEndDate(instanceId, 'final', PAST);

    const first = await completeEndedDecisions();
    expect(first.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);

    // No longer published, so the second sweep leaves it alone.
    const second = await completeEndedDecisions();
    expect(second.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a decision stuck in an earlier phase, then it stays published even though the last phase dates have passed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;

    // Still in 'initial'; both end dates in the past.
    await setPhaseEndDate(instanceId, 'initial', PAST);
    await setPhaseEndDate(instanceId, 'final', PAST);

    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given a last phase with no end date, then the decision never auto-completes', async ({
    task,
    onTestFinished,
  }) => {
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
    await setPhaseEndDate(instanceId, 'final', undefined);

    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given a draft whose phases all ended, then the sweep does not touch it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.DRAFT,
    });
    const instanceId = setup.instance.instance.id;

    await setPhaseEndDate(instanceId, 'initial', PAST);
    await setPhaseEndDate(instanceId, 'final', PAST);
    await db
      .update(processInstances)
      .set({ currentStateId: 'final' })
      .where(eq(processInstances.id, instanceId));

    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.DRAFT);
  });

  it('given a completed decision whose last phase end date moves into the future, then the update reverts it to published', async ({
    task,
    onTestFinished,
  }) => {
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
    await setPhaseEndDate(instanceId, 'final', PAST);
    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);

    await updateDecisionInstance({
      instanceId,
      phases: [{ phaseId: 'initial' }, { phaseId: 'final', endDate: FUTURE }],
      user: setup.user,
    });

    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given a completed decision edited without moving the end date, then it stays completed', async ({
    task,
    onTestFinished,
  }) => {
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
    await setPhaseEndDate(instanceId, 'final', PAST);
    await completeEndedDecisions();

    await updateDecisionInstance({
      instanceId,
      phases: [
        { phaseId: 'initial' },
        { phaseId: 'final', name: 'Renamed Final Phase' },
      ],
      user: setup.user,
    });

    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a legacy instance whose phases live only in instanceData, then the sweep still completes it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;

    await makeLegacyInstance(instanceId, { final: PAST });
    await db
      .update(processInstances)
      .set({ currentStateId: 'final' })
      .where(eq(processInstances.id, instanceId));

    const result = await completeEndedDecisions();
    expect(result.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a completed decision that gains a phase after its last, then the update reverts it to published', async ({
    task,
    onTestFinished,
  }) => {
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
    await setPhaseEndDate(instanceId, 'final', PAST);
    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);

    // 'final' is no longer the last phase, so the decision has somewhere to go.
    await updateDecisionInstance({
      instanceId,
      phases: [
        { phaseId: 'initial' },
        { phaseId: 'final' },
        { phaseId: 'wrap-up', name: 'Wrap-up', endDate: FUTURE },
      ],
      user: setup.user,
    });

    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });
});
