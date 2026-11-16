import { Channels, MAX_PHASES_PER_DECISION } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  PHASE_NAME,
  createUnauthenticatedCaller,
  loadBlobPhases,
  loadPhaseRows,
  loadTransitionLinks,
  setupPhase,
  setupPublishedDateDecision,
} from '../../../test/helpers/phaseTestUtils';
import {
  createAuthenticatedCaller,
  createChannelRecordingCaller,
} from '../../../test/supabase-utils';

describe.concurrent('reorderPhases', () => {
  it('broadcasts on the decision instance channel', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminEmail } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    await caller.decision.reorderPhases({
      instanceId,
      phases: [
        { phaseId: results.id },
        { phaseId: review.id },
        { phaseId: vote.id },
      ],
    });

    expect(mutationChannels).toEqual([Channels.decisionInstance(instanceId)]);
  });

  it('broadcasts nothing when the reorder is refused', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, createMemberEmail } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      await createMemberEmail(),
    );

    await expect(
      caller.decision.reorderPhases({
        instanceId,
        phases: [
          { phaseId: results.id },
          { phaseId: review.id },
          { phaseId: vote.id },
        ],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(mutationChannels).toEqual([]);
  });

  it('sets the new order and returns the phases in it', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;

    const result = await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [
        { phaseId: results.id },
        { phaseId: review.id },
        { phaseId: vote.id },
      ],
    });

    expect(
      result.items.map(({ id, name, sortOrder }) => ({ id, name, sortOrder })),
    ).toEqual([
      { id: results.id, name: 'Results', sortOrder: 0 },
      { id: review.id, name: PHASE_NAME, sortOrder: 1 },
      { id: vote.id, name: 'Vote', sortOrder: 2 },
    ]);
  });

  it('moves the dates sent with the order and keeps the rest of the data', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;
    await adminCaller.decision.updatePhase({
      phaseId: vote.id,
      data: {
        description: 'Cast a ballot',
        startDate: '2026-11-01T00:00:00.000Z',
        endDate: '2026-11-07T00:00:00.000Z',
      },
    });

    const result = await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [
        {
          phaseId: vote.id,
          startDate: '2026-10-01T00:00:00.000Z',
          endDate: '2026-10-07T00:00:00.000Z',
        },
        { phaseId: review.id },
        { phaseId: results.id },
      ],
    });

    expect(result.items[0]).toMatchObject({
      id: vote.id,
      data: {
        description: 'Cast a ballot',
        startDate: '2026-10-01T00:00:00.000Z',
        endDate: '2026-10-07T00:00:00.000Z',
      },
    });
    expect(result.items[1]?.data).toEqual({});
  });

  it('refuses a list that leaves out, repeats or adds a phase', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;

    const badLists = [
      [{ phaseId: review.id }, { phaseId: vote.id }],
      [{ phaseId: review.id }, { phaseId: vote.id }, { phaseId: vote.id }],
      [{ phaseId: review.id }, { phaseId: vote.id }, { phaseId: randomUUID() }],
      [
        { phaseId: review.id },
        { phaseId: vote.id },
        { phaseId: results.id },
        { phaseId: randomUUID() },
      ],
    ];

    for (const list of badLists) {
      await expect(
        adminCaller.decision.reorderPhases({ instanceId, phases: list }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    }

    const unchanged = await adminCaller.decision.reorderPhases({
      instanceId,
      phases: phases.map((phase) => ({ phaseId: phase.id })),
    });
    expect(unchanged.items.map((phase) => phase.id)).toEqual(
      phases.map((phase) => phase.id),
    );
  });

  it('rolls back the rows it would mint when a decision with no rows is sent unknown phases', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    const adminCaller = await createAuthenticatedCaller(setup.userEmail);
    const blobPhases = await loadBlobPhases(instanceId);
    expect(blobPhases.length).toBeGreaterThan(1);
    const [row] = await loadPhaseRows(instanceId);
    expect(row).toBeDefined();
    await testData.removePhaseRows(instanceId);
    expect(await loadPhaseRows(instanceId)).toHaveLength(0);

    await expect(
      adminCaller.decision.reorderPhases({
        instanceId,
        phases: blobPhases.map(() => ({ phaseId: randomUUID() })),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    expect(await loadPhaseRows(instanceId)).toHaveLength(0);
    expect(await loadBlobPhases(instanceId)).toEqual(blobPhases);
  });

  it('reschedules and relinks the transitions of a published decision', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, initial, final, endDate } =
      await setupPublishedDateDecision(task, onTestFinished);
    const extra = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Extra',
      sortOrder: 2,
    });
    expect(await loadTransitionLinks(instanceId)).toEqual([
      {
        fromStateId: 'initial',
        toStateId: 'final',
        fromPhaseId: initial.id,
        toPhaseId: final.id,
        scheduledDate: endDate,
      },
    ]);

    await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [initial, extra, final].map(({ id }) => ({ phaseId: id })),
    });

    expect(await loadTransitionLinks(instanceId)).toEqual([
      {
        fromStateId: 'initial',
        toStateId: extra.slug,
        fromPhaseId: initial.id,
        toPhaseId: extra.id,
        scheduledDate: endDate,
      },
    ]);

    const linksBefore = await loadTransitionLinks(instanceId);
    const blobBefore = await loadBlobPhases(instanceId);
    await expect(
      adminCaller.decision.reorderPhases({
        instanceId,
        phases: [extra, final, initial].map(({ id }) => ({ phaseId: id })),
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ValidationError',
        message:
          'Phases up to the current phase cannot be removed, added or reordered',
      },
    });

    expect(await loadTransitionLinks(instanceId)).toEqual(linksBefore);
    expect(await loadBlobPhases(instanceId)).toEqual(blobBefore);
  });

  it('refuses a phase from another decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const other = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.reorderPhases({
        instanceId,
        phases: [
          ...phases.slice(1).map((phase) => ({ phaseId: phase.id })),
          { phaseId: other.phase.id },
        ],
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('rejects a member without decisions ADMIN', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, createMemberCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const caller = await createMemberCaller();

    await expect(
      caller.decision.reorderPhases({
        instanceId,
        phases: [...phases].reverse().map((phase) => ({ phaseId: phase.id })),
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    const [review] = phases;
    await expect(
      caller.decision.reorderPhases({
        instanceId,
        phases: [{ phaseId: review.id }, { phaseId: review.id }],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('rejects the admin of a different decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, createOtherDecisionAdminCaller } =
      await setupPhases(task, onTestFinished);
    const caller = await createOtherDecisionAdminCaller();

    await expect(
      caller.decision.reorderPhases({
        instanceId,
        phases: [...phases].reverse().map((phase) => ({ phaseId: phase.id })),
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('returns not found for an unknown decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, adminCaller } = await setupPhases(task, onTestFinished);

    await expect(
      adminCaller.decision.reorderPhases({
        instanceId: randomUUID(),
        phases: phases.map((phase) => ({ phaseId: phase.id })),
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('rejects bad input', async ({ task, onTestFinished }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;

    const badInputs = [
      { instanceId, phases: [] },
      { instanceId: 'not-a-uuid', phases: [{ phaseId: review.id }] },
      {
        instanceId,
        phases: [
          { phaseId: review.id, startDate: 'tomorrow' },
          { phaseId: vote.id },
          { phaseId: results.id },
        ],
      },
      {
        instanceId,
        phases: Array.from({ length: MAX_PHASES_PER_DECISION + 1 }, () => ({
          phaseId: randomUUID(),
        })),
      },
    ];

    for (const input of badInputs) {
      await expect(
        adminCaller.decision.reorderPhases(input),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
  });

  it('requires authentication', async () => {
    const caller = await createUnauthenticatedCaller();

    await expect(
      caller.decision.reorderPhases({
        instanceId: randomUUID(),
        phases: [{ phaseId: randomUUID() }],
      }),
    ).rejects.toMatchObject({
      cause: { name: 'AccessTierError', callerTier: 'none' },
    });
  });
});

type OnTestFinished = Parameters<typeof setupPhase>[1];

const setupPhases = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const setup = await setupPhase(task, onTestFinished);
  const instanceId = setup.phase.processInstanceId;

  const [vote, results] = await Promise.all(
    ['Vote', 'Results'].map((name, index) =>
      setup.adminCaller.decision.createPhase({
        instanceId,
        name,
        sortOrder: index + 1,
      }),
    ),
  );
  if (!vote || !results) {
    throw new Error('Failed to create the test phases');
  }
  setup.trackProfileForCleanup(vote.profileId);
  setup.trackProfileForCleanup(results.profileId);

  return {
    ...setup,
    instanceId,
    phases: [setup.phase, vote, results] as const,
  };
};
