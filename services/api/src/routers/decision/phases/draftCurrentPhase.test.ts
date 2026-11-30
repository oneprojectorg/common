import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { loadPhaseRows } from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

describe.concurrent("a draft decision's current phase", () => {
  it('moves to the new first phase when the first phase is deleted', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } = await setupDraft(
      task,
      onTestFinished,
    );
    const [first, second] = rows;
    if (!first || !second) {
      throw new Error('Fixture needs two phases');
    }
    expect(await loadCurrentPhaseId(instanceId)).toBe(first.data.phaseId);

    await adminCaller.decision.deletePhase({ phaseId: first.id });

    expect(await loadCurrentPhaseId(instanceId)).toBe(second.data.phaseId);
  });

  it('moves to whichever phase a reorder puts first', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } = await setupDraft(
      task,
      onTestFinished,
    );
    const last = rows.at(-1);
    if (!last || rows.length < 2) {
      throw new Error('Fixture needs two phases');
    }

    await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [last, ...rows.slice(0, -1)].map(({ id }) => ({ phaseId: id })),
    });

    expect(await loadCurrentPhaseId(instanceId)).toBe(last.data.phaseId);
  });

  it('is the first phase once published, even when it named a deleted phase', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } = await setupDraft(
      task,
      onTestFinished,
    );
    await db
      .update(processInstances)
      .set({ currentStateId: 'deleted-phase' })
      .where(eq(processInstances.id, instanceId));

    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });

    expect(await loadCurrentPhaseId(instanceId)).toBe(rows[0]?.data.phaseId);
  });

  it('stays put on a published decision when its phases are reordered', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } = await setupDraft(
      task,
      onTestFinished,
    );
    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });
    const [first, second] = rows;
    if (!first || !second) {
      throw new Error('Fixture needs two phases');
    }

    await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [second, first].map(({ id }) => ({ phaseId: id })),
    });

    expect(await loadCurrentPhaseId(instanceId)).toBe(first.data.phaseId);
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

  return {
    instanceId,
    adminCaller: await createAuthenticatedCaller(setup.userEmail),
    rows: await loadPhaseRows(instanceId),
  };
};

const loadCurrentPhaseId = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { currentStateId: true },
  });
  return instance?.currentStateId;
};
