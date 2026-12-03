import { STARTED_PHASES_LOCKED } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  loadInstanceData,
  loadPhaseRows,
} from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

// A current phase id that names no phase of the decision.
const DELETED_PHASE_ID = 'deleted-phase';

describe.concurrent("a draft decision's current phase", () => {
  it('moves to the new first phase when the first phase is deleted', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, first, second } = await setupDraft(
      task,
      onTestFinished,
    );
    expect(await loadCurrentPhaseId(instanceId)).toBe(first.phaseId);

    await adminCaller.decision.deletePhase({ phaseId: first.id });

    expect(await loadCurrentPhaseId(instanceId)).toBe(second.phaseId);
  });

  it('moves to whichever phase a reorder puts first', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, first, second } = await setupDraft(
      task,
      onTestFinished,
    );

    await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [second, first].map(({ id }) => ({ phaseId: id })),
    });

    expect(await loadCurrentPhaseId(instanceId)).toBe(second.phaseId);
  });

  it('moves to a phase created at the top', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, testData } = await setupDraft(
      task,
      onTestFinished,
    );

    const created = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Kickoff',
      sortOrder: 0,
    });
    testData.trackProfileForCleanup(created.profileId);

    const [top] = await loadPhaseRows(instanceId);
    expect(top?.id).toBe(created.id);
    // A phase created here has no template key, so its profile slug is its id.
    expect(await loadCurrentPhaseId(instanceId)).toBe(created.slug);
  });

  it('is the first phase once published, even when it named a deleted phase', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, first } = await setupDraft(
      task,
      onTestFinished,
    );
    await setCurrentPhaseId(instanceId, DELETED_PHASE_ID);
    expect(await loadCurrentPhaseId(instanceId)).toBe(DELETED_PHASE_ID);

    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });

    expect(await loadCurrentPhaseId(instanceId)).toBe(first.phaseId);
  });

  it('is the first phase of the order a publishing save writes', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, first, second } = await setupDraft(
      task,
      onTestFinished,
    );
    await setCurrentPhaseId(instanceId, DELETED_PHASE_ID);

    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
      phases: [second, first].map(({ phaseId }) => ({ phaseId })),
    });

    expect(await loadCurrentPhaseId(instanceId)).toBe(second.phaseId);
  });

  it('stays put on a published decision when a reorder moves it', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, first, second } = await setupDraft(
      task,
      onTestFinished,
    );
    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });

    await expect(
      adminCaller.decision.reorderPhases({
        instanceId,
        phases: [second, first].map(({ id }) => ({ phaseId: id })),
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError', message: STARTED_PHASES_LOCKED },
    });

    expect((await loadPhaseRows(instanceId)).map(({ id }) => id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(await loadCurrentPhaseId(instanceId)).toBe(first.phaseId);
  });
});

const setupDraft = async (
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = setup.instance.instance.id;
  const [rows, adminCaller] = await Promise.all([
    loadPhaseRows(instanceId),
    createAuthenticatedCaller(setup.userEmail),
  ]);
  const [first, second] = rows.map((row) => {
    const { phaseId } = row.data;
    if (!phaseId) {
      throw new Error('Fixture phases need a template phase id');
    }
    return { ...row, phaseId };
  });
  if (!first || !second) {
    throw new Error('Fixture needs two phases');
  }

  return {
    testData,
    instanceId,
    adminCaller,
    first,
    second,
  };
};

const setCurrentPhaseId = (instanceId: string, currentStateId: string) =>
  db
    .update(processInstances)
    .set({ currentStateId })
    .where(eq(processInstances.id, instanceId));

const loadCurrentPhaseId = async (instanceId: string) =>
  (await loadInstanceData(instanceId)).instance.currentStateId;
