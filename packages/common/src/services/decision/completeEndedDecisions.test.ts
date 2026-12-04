import { TestDecisionsDataManager } from '@op/common/testing';
import { and, db, eq, inArray } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  decisionProcessResults,
  processInstances,
  processPhases,
  profiles,
  stateTransitionHistory,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../utils';
import { completeEndedDecisions } from './completeEndedDecisions';
import { createPhase } from './createPhase';
import { deletePhase } from './deletePhase';
import { listPhases, phaseIdOf } from './phaseHelpers';
import { reorderPhases } from './reorderPhases';
import { getInstancePhases } from './schemas/instanceData';
import { updateDecisionInstance } from './updateDecisionInstance';
import { updatePhase } from './updatePhase';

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

const readUpdatedAt = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { updatedAt: true },
  });
  if (!instance) {
    throw new Error(`Instance ${instanceId} not found`);
  }
  return instance.updatedAt;
};

const confirmSelection = (instanceId: string, toStateId: string) =>
  db
    .update(stateTransitionHistory)
    .set({ selectionConfirmedAt: new Date() })
    .where(
      and(
        eq(stateTransitionHistory.processInstanceId, instanceId),
        eq(stateTransitionHistory.toStateId, toStateId),
      ),
    );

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

const makeLegacyInstance = async (
  instanceId: string,
  endDates: Record<string, string>,
  currentStateId?: string,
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
    .set({
      instanceData: {
        ...record.instanceData,
        phases,
        ...(currentStateId ? { currentStateId } : {}),
      },
    })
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
    const completedAt = await readUpdatedAt(instanceId);

    const second = await completeEndedDecisions();
    expect(second.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
    await expect(readUpdatedAt(instanceId)).resolves.toBe(completedAt);
  });

  it('given a failed final result run, then the sweep holds the decision published until a successful one lands', async ({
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

    // What a crashed processResults run leaves behind (it stamps its own
    // failure row and onPhaseAdvanced swallows the error).
    await db.insert(decisionProcessResults).values({
      processInstanceId: instanceId,
      success: false,
      errorMessage: 'simulated pipeline failure',
    });

    const held = await completeEndedDecisions();
    expect(held.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);

    // A later retry writes a successful row; the next sweep completes.
    await db.insert(decisionProcessResults).values({
      processInstanceId: instanceId,
      success: true,
      executedAt: new Date(Date.now() + 1000).toISOString(),
    });

    const completed = await completeEndedDecisions();
    expect(completed.failed).toBe(0);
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

  it('given a decision that does not satisfy the completion rule, then a manual COMPLETED write is rejected', async ({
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

    await expect(
      updateDecisionInstance({
        instanceId,
        status: ProcessStatus.COMPLETED,
        user: setup.user,
      }),
    ).rejects.toThrow(ValidationError);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given a draft decision in an ended last phase, then a manual COMPLETED write is rejected', async ({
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

    await db
      .update(processInstances)
      .set({ currentStateId: 'final' })
      .where(eq(processInstances.id, instanceId));
    await setPhaseEndDate(instanceId, 'final', PAST);

    await expect(
      updateDecisionInstance({
        instanceId,
        status: ProcessStatus.COMPLETED,
        user: setup.user,
      }),
    ).rejects.toThrow(ValidationError);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.DRAFT);
  });

  it('given a decision in its ended last phase, then a manual COMPLETED write succeeds', async ({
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

    await updateDecisionInstance({
      instanceId,
      status: ProcessStatus.COMPLETED,
      user: setup.user,
    });
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a COMPLETED write whose own phase rewrite breaks the rule, then it is rejected', async ({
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

    await expect(
      updateDecisionInstance({
        instanceId,
        status: ProcessStatus.COMPLETED,
        phases: [{ phaseId: 'initial' }, { phaseId: 'final', endDate: FUTURE }],
        user: setup.user,
      }),
    ).rejects.toThrow(ValidationError);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given a legacy instance in an ended last phase, then a manual COMPLETED write succeeds', async ({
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

    await makeLegacyInstance(instanceId, { final: PAST }, 'final');
    await db
      .update(processInstances)
      .set({ currentStateId: 'final' })
      .where(eq(processInstances.id, instanceId));

    await updateDecisionInstance({
      instanceId,
      status: ProcessStatus.COMPLETED,
      user: setup.user,
    });
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a completed decision, deleting an earlier phase is refused and it stays completed', async ({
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

    const rows = await listPhases({ db, processInstanceId: instanceId });
    const initialRow = rows.find((row) => phaseIdOf(row) === 'initial');
    if (!initialRow) {
      throw new Error(`Initial phase row not found on instance ${instanceId}`);
    }
    // Every phase of a completed decision has started, and started phases
    // are locked against structure changes.
    await expect(
      deletePhase({ user: setup.user, phaseId: initialRow.id }),
    ).rejects.toThrow(ValidationError);

    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a completed decision, reordering its phases is refused and it stays completed', async ({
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

    const rows = await listPhases({ db, processInstanceId: instanceId });
    const initialRow = rows.find((row) => phaseIdOf(row) === 'initial');
    const finalRow = rows.find((row) => phaseIdOf(row) === 'final');
    if (!initialRow || !finalRow) {
      throw new Error(`Phase rows not found on instance ${instanceId}`);
    }
    // Every phase of a completed decision has started, and started phases
    // are locked against structure changes, so the last phase cannot change
    // this way (an end-date move is the path that reverts completion).
    await expect(
      reorderPhases({
        user: setup.user,
        processInstanceId: instanceId,
        phases: [{ phaseId: finalRow.id }, { phaseId: initialRow.id }],
      }),
    ).rejects.toThrow(ValidationError);

    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a sweep run with an older now, then the completion stamps updatedAt at write time', async ({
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
    const threeDaysAgo = new Date(
      Date.now() - 3 * 24 * 60 * 60 * 1000,
    ).toISOString();
    await setPhaseEndDate(instanceId, 'final', threeDaysAgo);

    const result = await completeEndedDecisions({ now: PAST });
    expect(result.failed).toBe(0);

    const instance = await db.query.processInstances.findFirst({
      where: { id: instanceId },
      columns: { status: true, updatedAt: true },
    });
    expect(instance?.status).toBe(ProcessStatus.COMPLETED);
    expect(Date.parse(instance?.updatedAt ?? '')).toBeGreaterThan(
      Date.now() - 60 * 1000,
    );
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

  it('given a completed decision whose last phase is extended through updatePhase, then the phase write reverts it to published', async ({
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

    const rows = await listPhases({ db, processInstanceId: instanceId });
    const finalRow = rows.find((row) => phaseIdOf(row) === 'final');
    if (!finalRow) {
      throw new Error(`Final phase row not found on instance ${instanceId}`);
    }
    await updatePhase({
      user: setup.user,
      phaseId: finalRow.id,
      data: { endDate: FUTURE },
    });

    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given a completed decision that gains a phase through createPhase, then the phase write reverts it to published', async ({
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

    await createPhase({
      user: setup.user,
      processInstanceId: instanceId,
      name: 'Wrap-up',
      sortOrder: 2,
      data: { endDate: FUTURE },
    });

    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given an ended last phase whose inbound selection awaits approval, then the sweep holds completion until the confirm', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: {
        id: 'held-selection',
        version: '1.0.0',
        name: 'Held Selection',
        phases: [
          {
            id: 'initial',
            name: 'Initial Phase',
            rules: {
              proposals: { submit: true },
              advancement: { method: 'manual' },
            },
            selectionPipeline: { version: '1.0.0', blocks: [] },
          },
          {
            id: 'final',
            name: 'Final Phase',
            rules: { advancement: { method: 'manual' } },
          },
        ],
      },
    });
    const instanceId = setup.instance.instance.id;

    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Held pick' },
      status: ProposalStatus.SUBMITTED,
    });

    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(advanced).toMatchObject({
      conflict: false,
      selectionAwaitingApproval: true,
    });
    await setPhaseEndDate(instanceId, 'final', PAST);

    const held = await completeEndedDecisions();
    expect(held.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);

    await confirmSelection(instanceId, 'final');

    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given picks held for approval in the ended last phase, then a manual COMPLETED write is rejected', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: {
        id: 'held-selection-complete',
        version: '1.0.0',
        name: 'Held Selection Complete',
        phases: [
          {
            id: 'initial',
            name: 'Initial Phase',
            rules: {
              proposals: { submit: true },
              advancement: { method: 'manual' },
            },
            selectionPipeline: { version: '1.0.0', blocks: [] },
          },
          {
            id: 'final',
            name: 'Final Phase',
            rules: { advancement: { method: 'manual' } },
          },
        ],
      },
    });
    const instanceId = setup.instance.instance.id;

    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Held pick' },
      status: ProposalStatus.SUBMITTED,
    });

    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(advanced).toMatchObject({
      conflict: false,
      selectionAwaitingApproval: true,
    });
    await setPhaseEndDate(instanceId, 'final', PAST);

    await expect(
      updateDecisionInstance({
        instanceId,
        status: ProcessStatus.COMPLETED,
        user: setup.user,
      }),
    ).rejects.toThrow(ValidationError);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given a legacy instance whose inbound selection was never confirmed, then the sweep still completes it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: {
        id: 'legacy-held-selection',
        version: '1.0.0',
        name: 'Legacy Held Selection',
        phases: [
          {
            id: 'initial',
            name: 'Initial Phase',
            rules: {
              proposals: { submit: true },
              advancement: { method: 'manual' },
            },
            selectionPipeline: { version: '1.0.0', blocks: [] },
          },
          {
            id: 'final',
            name: 'Final Phase',
            rules: { advancement: { method: 'manual' } },
          },
        ],
      },
    });
    const instanceId = setup.instance.instance.id;

    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Legacy pick' },
      status: ProposalStatus.SUBMITTED,
    });

    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(advanced).toMatchObject({
      conflict: false,
      selectionAwaitingApproval: true,
    });

    await makeLegacyInstance(instanceId, { final: PAST }, 'final');

    const swept = await completeEndedDecisions();
    expect(swept.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given an ended last phase whose pipeline held no picks but candidates remain, then the sweep waits for the manual selection', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: {
        id: 'manual-selection',
        version: '1.0.0',
        name: 'Manual Selection',
        phases: [
          {
            id: 'initial',
            name: 'Initial Phase',
            rules: {
              proposals: { submit: true },
              advancement: { method: 'manual' },
            },
            selectionPipeline: {
              version: '1.0.0',
              blocks: [{ id: 'limit-block', type: 'limit', count: 0 }],
            },
          },
          {
            id: 'final',
            name: 'Final Phase',
            rules: { advancement: { method: 'manual' } },
          },
        ],
      },
    });
    const instanceId = setup.instance.instance.id;

    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Selectable candidate' },
      status: ProposalStatus.SUBMITTED,
    });

    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(advanced).toMatchObject({ conflict: false });
    await setPhaseEndDate(instanceId, 'final', PAST);

    const held = await completeEndedDecisions();
    expect(held.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);

    await confirmSelection(instanceId, 'final');

    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given an ended last phase entered without a pipeline while candidates remain, then the sweep waits for the manual selection', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: {
        id: 'manual-no-pipeline',
        version: '1.0.0',
        name: 'Manual Without Pipeline',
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
      },
    });
    const instanceId = setup.instance.instance.id;

    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Unselected candidate' },
      status: ProposalStatus.SUBMITTED,
    });

    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(advanced).toMatchObject({ conflict: false });
    await setPhaseEndDate(instanceId, 'final', PAST);

    const held = await completeEndedDecisions();
    expect(held.failed).toBe(0);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);

    await confirmSelection(instanceId, 'final');

    await completeEndedDecisions();
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.COMPLETED);
  });

  it('given a pending selection into the ended last phase, then a manual COMPLETED write is rejected', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: {
        id: 'manual-no-pipeline-complete',
        version: '1.0.0',
        name: 'Manual Without Pipeline Complete',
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
      },
    });
    const instanceId = setup.instance.instance.id;

    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Pending pick' },
      status: ProposalStatus.SUBMITTED,
    });

    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(advanced).toMatchObject({ conflict: false });
    await setPhaseEndDate(instanceId, 'final', PAST);

    await expect(
      updateDecisionInstance({
        instanceId,
        status: ProcessStatus.COMPLETED,
        user: setup.user,
      }),
    ).rejects.toThrow(ValidationError);
    await expect(readStatus(instanceId)).resolves.toBe(ProcessStatus.PUBLISHED);
  });

  it('given an ended last phase whose pipeline had no candidates at all, then the sweep completes the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: {
        id: 'empty-selection',
        version: '1.0.0',
        name: 'Empty Selection',
        phases: [
          {
            id: 'initial',
            name: 'Initial Phase',
            rules: {
              proposals: { submit: true },
              advancement: { method: 'manual' },
            },
            selectionPipeline: { version: '1.0.0', blocks: [] },
          },
          {
            id: 'final',
            name: 'Final Phase',
            rules: { advancement: { method: 'manual' } },
          },
        ],
      },
    });
    const instanceId = setup.instance.instance.id;

    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(advanced).toMatchObject({ conflict: false });
    await setPhaseEndDate(instanceId, 'final', PAST);

    const swept = await completeEndedDecisions();
    expect(swept.failed).toBe(0);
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
