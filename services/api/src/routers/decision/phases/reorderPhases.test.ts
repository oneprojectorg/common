import {
  Channels,
  MAX_PHASES_PER_DECISION,
  STARTED_PHASES_LOCKED,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { processPhases } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  DAY_MS,
  PHASE_NAME,
  createUnauthenticatedCaller,
  loadBlobPhases,
  loadPhaseRows,
  loadTransitionLinks,
  setupDraftDecisionWithPastPhases,
  setupPhase,
  setupPublishedDateDecision,
  setupPublishedDecisionAtThirdPhase,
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

  it('returns the review form of a reordered phase next to its data', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;
    const rubric = {
      type: 'object' as const,
      properties: { impact: { type: 'integer' as const, title: 'Impact' } },
    };
    const saved = await adminCaller.decision.updatePhase({
      phaseId: review.id,
      data: { formSchemas: [{ type: 'review', schema: rubric }] },
    });

    const result = await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [
        { phaseId: vote.id },
        { phaseId: review.id },
        { phaseId: results.id },
      ],
    });

    const reordered = result.items.find(({ id }) => id === review.id);
    expect(reordered?.formSchemas).toEqual(saved.formSchemas);
    expect(reordered?.formSchemas).toMatchObject([
      { type: 'review', schema: rubric },
    ]);
    expect(reordered?.data).not.toHaveProperty('formSchemas');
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

  it('accepts a phase that starts and ends on the same day', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;
    const sameDay = {
      startDate: '2026-10-01T00:00:00.000Z',
      endDate: '2026-10-01T00:00:00.000Z',
    };

    const result = await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [
        { phaseId: vote.id, ...sameDay },
        { phaseId: review.id },
        { phaseId: results.id },
      ],
    });

    expect(result.items[0]).toMatchObject({ id: vote.id, data: sameDay });
  });

  it('refuses dates that end a phase before it starts and keeps the order', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;
    await adminCaller.decision.updatePhase({
      phaseId: results.id,
      data: { startDate: '2026-11-08T00:00:00.000Z' },
    });

    const reversedPlacements = [
      {
        phaseId: vote.id,
        startDate: '2026-10-07T00:00:00.000Z',
        endDate: '2026-10-01T00:00:00.000Z',
      },
      { phaseId: results.id, endDate: '2026-11-01T00:00:00.000Z' },
    ];

    const before = await loadPhaseRows(instanceId);

    for (const placement of reversedPlacements) {
      await expect(
        adminCaller.decision.reorderPhases({
          instanceId,
          phases: [
            ...phases
              .filter((phase) => phase.id !== placement.phaseId)
              .reverse()
              .map((phase) => ({ phaseId: phase.id })),
            placement,
          ],
        }),
      ).rejects.toMatchObject({
        cause: {
          name: 'ValidationError',
          message: expect.stringContaining('cannot end before it starts'),
        },
      });
    }

    expect(await loadPhaseRows(instanceId)).toEqual(before);
    expect(before.map((row) => row.id)).toEqual([
      review.id,
      vote.id,
      results.id,
    ]);
  });

  it('still reorders a phase whose stored dates are already reversed', async ({
    task,
    onTestFinished,
  }) => {
    const { phases, instanceId, adminCaller } = await setupPhases(
      task,
      onTestFinished,
    );
    const [review, vote, results] = phases;
    const reversed = {
      startDate: '2026-10-07T00:00:00.000Z',
      endDate: '2026-10-01T00:00:00.000Z',
    };
    await db
      .update(processPhases)
      .set({ data: reversed })
      .where(eq(processPhases.id, vote.id));

    const result = await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [
        { phaseId: vote.id, ...reversed },
        { phaseId: results.id },
        { phaseId: review.id },
      ],
    });

    expect(result.items.map((phase) => phase.id)).toEqual([
      vote.id,
      results.id,
      review.id,
    ]);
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
  });

  it('refuses moving the current phase of a published decision', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, initial, final } =
      await setupPublishedDateDecision(task, onTestFinished);
    const linksBefore = await loadTransitionLinks(instanceId);
    const blobBefore = await loadBlobPhases(instanceId);

    await expect(
      adminCaller.decision.reorderPhases({
        instanceId,
        phases: [final, initial].map(({ id }) => ({ phaseId: id })),
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError', message: STARTED_PHASES_LOCKED },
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

describe.concurrent('reorderPhases past phases', () => {
  it('refuses swapping two phases the decision has left', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } =
      await setupPublishedDecisionAtThirdPhase(task, onTestFinished);
    const rowsBefore = await loadPhaseRows(instanceId);

    await expect(
      adminCaller.decision.reorderPhases({
        instanceId,
        phases: [rows.review, rows.submission, rows.voting, rows.results].map(
          ({ id }) => ({ phaseId: id }),
        ),
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError', message: STARTED_PHASES_LOCKED },
    });

    expect(await loadPhaseRows(instanceId)).toEqual(rowsBefore);
  });

  it('accepts the same order with new dates on a past and the current phase', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } =
      await setupPublishedDecisionAtThirdPhase(task, onTestFinished);
    const endDate = new Date(Date.now() + 5 * DAY_MS).toISOString();
    const startDate = new Date(Date.now() - DAY_MS).toISOString();

    await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [
        { phaseId: rows.submission.id },
        { phaseId: rows.review.id, endDate },
        { phaseId: rows.voting.id, startDate },
        { phaseId: rows.results.id },
      ],
    });

    expect(await loadPhaseRows(instanceId)).toMatchObject([
      { id: rows.submission.id, data: rows.submission.data },
      { id: rows.review.id, data: { ...rows.review.data, endDate } },
      { id: rows.voting.id, data: { ...rows.voting.data, startDate } },
      { id: rows.results.id, data: rows.results.data },
    ]);
  });

  it('reorders the phases after the current one', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows, testData } =
      await setupPublishedDecisionAtThirdPhase(task, onTestFinished);
    const added = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Appeals',
      sortOrder: rows.results.sortOrder,
    });
    testData.trackProfileForCleanup(added.profileId);
    const endDate = new Date(Date.now() + 5 * DAY_MS).toISOString();

    await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [
        { phaseId: rows.submission.id },
        { phaseId: rows.review.id },
        { phaseId: rows.voting.id },
        { phaseId: rows.results.id, endDate },
        { phaseId: added.id },
      ],
    });

    expect((await loadPhaseRows(instanceId)).map(({ id }) => id)).toEqual([
      rows.submission.id,
      rows.review.id,
      rows.voting.id,
      rows.results.id,
      added.id,
    ]);
  });

  it('swaps two phases the decision has left while it is a draft', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } =
      await setupDraftDecisionWithPastPhases(task, onTestFinished);

    await adminCaller.decision.reorderPhases({
      instanceId,
      phases: [rows.review, rows.submission, rows.voting, rows.results].map(
        ({ id }) => ({ phaseId: id }),
      ),
    });

    expect((await loadPhaseRows(instanceId)).map(({ id }) => id)).toEqual([
      rows.review.id,
      rows.submission.id,
      rows.voting.id,
      rows.results.id,
    ]);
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
