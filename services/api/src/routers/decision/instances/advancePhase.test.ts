import { mockCollab } from '@op/collab/testing';
import {
  advancePhase,
  getProposalIdsForPhase,
  parseProposalData,
  resolveManualSelectionStatus,
  resolvePhases,
  revertPhase,
} from '@op/common';
import {
  TestDecisionsDataManager,
  schemaMissingPipeline,
  schemaWithPipeline,
  schemaWithRankedBudgetPipeline,
  schemaWithThreePhasesAndPipelines,
} from '@op/common/testing';
import { type SQL, and, db, eq, sql } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  decisionTransitionProposals,
  eventOutbox,
  processInstances,
  processPhases,
  stateTransitionHistory,
} from '@op/db/schema';
import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import { listPhaseIds } from '../../../test/helpers/phaseTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);
// The unit the seeded proposals price their cost in.
const usd = { kind: 'currency', code: 'USD' } as const;

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

interface LoadedInstance {
  setup: Awaited<ReturnType<TestDecisionsDataManager['createDecisionSetup']>>;
  dbInstance: NonNullable<
    Awaited<ReturnType<typeof db.query.processInstances.findFirst>>
  >;
}

/** Loads a published instance from the DB. */
async function loadPublishedInstance(
  testData: TestDecisionsDataManager,
): Promise<LoadedInstance> {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
  });

  return {
    setup,
    dbInstance: await reloadInstance(setup.instance.instance.id),
  };
}

/** Reloads the instance row, e.g. after writes outside advancePhase. */
async function reloadInstance(
  instanceId: string,
): Promise<LoadedInstance['dbInstance']> {
  const dbInstance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
  });

  if (!dbInstance) {
    throw new Error('Failed to reload instance');
  }

  return dbInstance;
}

/** Calls advancePhase with the loaded instance and given override fields. */
async function callAdvancePhase(
  loaded: LoadedInstance,
  overrides: Partial<Parameters<typeof advancePhase>[0]> & {
    fromPhaseId: string;
    toPhaseId: string;
  },
) {
  const { dbInstance } = loaded;
  return db.transaction(async (tx) =>
    advancePhase({
      db: tx,
      instance: await resolvePhases({ instance: dbInstance }),
      triggeredByProfileId: null,
      ...overrides,
    }),
  );
}

// Phases resolve from their rows, so config edits go on the row's data.
async function holdPhaseSelection(
  instanceId: string,
  phaseId: string,
): Promise<void> {
  const rules = sql`coalesce(${processPhases.data} -> 'rules', '{}'::jsonb)`;
  const advancement = sql`coalesce(${rules} -> 'advancement', '{"method":"manual"}'::jsonb) || '{"needsApproval":true}'::jsonb`;
  await patchPhaseDataWith(
    instanceId,
    phaseId,
    sql`jsonb_build_object('rules', ${rules} || jsonb_build_object('advancement', ${advancement}))`,
  );
}

async function patchPhaseData(
  instanceId: string,
  phaseId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await patchPhaseDataWith(
    instanceId,
    phaseId,
    sql`${JSON.stringify(patch)}::jsonb`,
  );
}

async function patchPhaseDataWith(
  instanceId: string,
  phaseId: string,
  patch: SQL,
): Promise<void> {
  await db
    .update(processPhases)
    .set({ data: sql`${processPhases.data} || ${patch}` })
    .where(
      and(
        eq(processPhases.processInstanceId, instanceId),
        sql`${processPhases.data} ->> 'phaseId' = ${phaseId}`,
      ),
    );
}

describe.concurrent('advancePhase', () => {
  it('advances initial → final and writes history', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);

    const result = await callAdvancePhase(loaded, {
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });

    expect(result.conflict).toBe(false);
    if (result.conflict) throw new Error('unreachable');
    expect(result.transitionHistoryId).toBeDefined();

    const reloaded = await db.query.processInstances.findFirst({
      where: { id: loaded.dbInstance.id },
    });
    expect(reloaded!.currentStateId).toBe('final');

    expect(reloaded!.currentStateId).toBe('final');

    const history = await db.query.stateTransitionHistory.findFirst({
      where: { processInstanceId: loaded.dbInstance.id },
    });
    expect(history).toBeDefined();
    expect(history!.fromStateId).toBe('initial');
    expect(history!.toStateId).toBe('final');
    expect(history!.triggeredByProfileId).toBeNull();
  });

  it('advances a decision that has no phase rows without creating any', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);
    await testData.removePhaseRows(loaded.dbInstance.id);

    const result = await callAdvancePhase(loaded, {
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    expect(result.conflict).toBe(false);
    expect(await listPhaseIds(loaded.dbInstance.id)).toEqual([]);
  });

  it('returns conflict when fromPhaseId does not match current state', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);

    const result = await callAdvancePhase(loaded, {
      fromPhaseId: 'final',
      toPhaseId: 'initial',
    });

    expect(result.conflict).toBe(true);

    const reloaded = await db.query.processInstances.findFirst({
      where: { id: loaded.dbInstance.id },
    });
    expect(reloaded!.currentStateId).toBe('initial');
  });

  it('returns conflict when instance is not PUBLISHED', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);

    // Demote the instance back to DRAFT — caller's snapshot is now stale
    await db
      .update(processInstances)
      .set({ status: ProcessStatus.DRAFT })
      .where(eq(processInstances.id, loaded.dbInstance.id));

    const result = await callAdvancePhase(loaded, {
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });

    expect(result.conflict).toBe(true);

    const reloaded = await db.query.processInstances.findFirst({
      where: { id: loaded.dbInstance.id },
    });
    expect(reloaded!.currentStateId).toBe('initial');
  });

  it('stores transitionData on the history row', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);

    await callAdvancePhase(loaded, {
      fromPhaseId: 'initial',
      toPhaseId: 'final',
      transitionData: { source: 'cron', batch: 42 },
    });

    const history = await db.query.stateTransitionHistory.findFirst({
      where: { processInstanceId: loaded.dbInstance.id },
    });
    expect(history!.transitionData).toEqual({ source: 'cron', batch: 42 });
  });

  it('persists submitted proposals into decisionTransitionProposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance;

    // Create + submit a proposal so it has a proposalHistory row
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Proposal A' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.submitProposal({ proposalId: proposal.id });

    await db
      .update(processInstances)
      .set({ status: ProcessStatus.PUBLISHED })
      .where(eq(processInstances.id, instance.instance.id));

    const dbInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    if (!dbInstance) {
      throw new Error('Failed to reload instance');
    }

    const result = await callAdvancePhase(
      { setup, dbInstance },
      { fromPhaseId: 'initial', toPhaseId: 'final' },
    );

    expect(result.conflict).toBe(false);
    if (result.conflict) throw new Error('unreachable');
    expect(result.selectedProposalIds).toContain(proposal.id);

    const joinRows = await db
      .select()
      .from(decisionTransitionProposals)
      .where(eq(decisionTransitionProposals.processInstanceId, dbInstance.id));
    expect(joinRows.length).toBe(1);
    expect(joinRows[0]!.proposalId).toBe(proposal.id);
    expect(joinRows[0]!.transitionHistoryId).toBe(result.transitionHistoryId);
  });

  it('does not write join rows when there are no selected proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);

    const result = await callAdvancePhase(loaded, {
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });

    expect(result.conflict).toBe(false);
    if (result.conflict) throw new Error('unreachable');
    expect(result.selectedProposalIds).toEqual([]);

    const joinRows = await db
      .select()
      .from(decisionTransitionProposals)
      .where(
        eq(decisionTransitionProposals.processInstanceId, loaded.dbInstance.id),
      );
    expect(joinRows.length).toBe(0);
  });

  it('selects by ranked-choice points and skips what the phase budget cannot cover', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, a, b, c } = await seedRankedBudgetVoting(
      testData,
      task.id,
    );
    await setPhaseBudgets(instanceId, { submission: 1, voting: 1000 });

    const result = await callAdvancePhase(
      { setup, dbInstance: await reloadInstance(instanceId) },
      { fromPhaseId: 'voting', toPhaseId: 'results' },
    );

    expect(result.conflict).toBe(false);
    if (result.conflict) {
      throw new Error('unreachable');
    }
    // a (400) and b (500) fit; d (300) exceeds the 100 left and is skipped; c (100) fits.
    expect(result.selectedProposalIds).toEqual([a.id, b.id, c.id]);

    // Each attachment carries what the pipeline computed; d was not attached.
    const attached = await db
      .select({
        proposalId: decisionTransitionProposals.proposalId,
        metadata: decisionTransitionProposals.metadata,
      })
      .from(decisionTransitionProposals)
      .where(
        eq(
          decisionTransitionProposals.transitionHistoryId,
          result.transitionHistoryId,
        ),
      )
      .orderBy(decisionTransitionProposals.createdAt);
    expect(
      new Map(attached.map((row) => [row.proposalId, row.metadata])),
    ).toEqual(
      new Map([
        [
          a.id,
          {
            rankPoints: 10,
            position: 1,
            cost: 400,
            budgetAvailable: 1000,
            unit: usd,
          },
        ],
        [
          b.id,
          {
            rankPoints: 8,
            position: 2,
            cost: 500,
            budgetAvailable: 600,
            unit: usd,
          },
        ],
        [
          c.id,
          {
            rankPoints: 3,
            position: 4,
            cost: 100,
            budgetAvailable: 100,
            unit: usd,
          },
        ],
      ]),
    );
  });

  it('places every proposal by its points when the admin sets a phase to ranked voting', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, a, b, c, d } = await seedRankedBudgetVoting(
      testData,
      task.id,
    );
    const caller = await createAuthenticatedCaller(setup.userEmail);
    // An admin-built voting phase has no pipeline.
    const [votingPhase] = await db
      .update(processPhases)
      .set({ data: sql`${processPhases.data} - 'selectionPipeline'` })
      .where(
        and(
          eq(processPhases.processInstanceId, instanceId),
          sql`${processPhases.data} ->> 'phaseId' = 'voting'`,
        ),
      )
      .returning({ id: processPhases.id });
    if (!votingPhase) {
      throw new Error('The seeded instance has no voting phase');
    }
    for (const ranked of [null, true]) {
      await caller.decision.updatePhase({
        phaseId: votingPhase.id,
        data: { rulesPatch: { voting: { ranked } } },
      });
    }
    await holdPhaseSelection(instanceId, 'voting');

    const result = await callAdvancePhase(
      { setup, dbInstance: await reloadInstance(instanceId) },
      { fromPhaseId: 'voting', toPhaseId: 'results' },
    );

    expect(result.conflict).toBe(false);
    if (result.conflict) {
      throw new Error('unreachable');
    }
    // Points: a 10, b 8, d 5, c 3.
    expect(result.selectedProposalIds).toEqual([a.id, b.id, d.id, c.id]);

    // The admin drops c.
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [d.id, b.id, a.id],
    });

    const results = await caller.decision.getInstanceResults({ instanceId });
    expect(
      results.items.map(({ id, selectionRank, rankPoints }) => ({
        id,
        selectionRank,
        rankPoints,
      })),
    ).toEqual([
      { id: a.id, selectionRank: 1, rankPoints: 10 },
      { id: b.id, selectionRank: 2, rankPoints: 8 },
      { id: d.id, selectionRank: 3, rankPoints: 5 },
    ]);
  });

  it('carries the count order and points to the confirm list and the results', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, a, b, c, d } = await seedRankedBudgetVoting(
      testData,
      task.id,
    );
    await setPhaseBudgets(instanceId, { submission: 1, voting: 1000 });
    await holdPhaseSelection(instanceId, 'voting');

    const result = await callAdvancePhase(
      { setup, dbInstance: await reloadInstance(instanceId) },
      { fromPhaseId: 'voting', toPhaseId: 'results' },
    );
    expect(result.conflict).toBe(false);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const candidates = await caller.decision.listSelectionCandidates({
      processInstanceId: instanceId,
    });
    // Count order, with d where the budget skipped it.
    expect(candidates.items.map(({ id }) => id)).toEqual([
      a.id,
      b.id,
      d.id,
      c.id,
    ]);
    expect(candidates.selectionCount).toEqual([
      {
        proposalId: a.id,
        position: 1,
        rankPoints: 10,
        voteCount: 2,
        firstRankCount: 2,
        cost: 400,
        budgetAvailable: 1000,
        unit: usd,
        isSelected: true,
      },
      {
        proposalId: b.id,
        position: 2,
        rankPoints: 8,
        voteCount: 2,
        firstRankCount: 0,
        cost: 500,
        budgetAvailable: 600,
        unit: usd,
        isSelected: true,
      },
      {
        proposalId: d.id,
        position: 3,
        rankPoints: 5,
        voteCount: 2,
        firstRankCount: 0,
        cost: 300,
        budgetAvailable: 100,
        unit: usd,
        isSelected: false,
      },
      {
        proposalId: c.id,
        position: 4,
        rankPoints: 3,
        voteCount: 1,
        firstRankCount: 0,
        cost: 100,
        budgetAvailable: 100,
        unit: usd,
        isSelected: true,
      },
    ]);

    // The admin drops b and adds d, which the count gave no place.
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [d.id, c.id, a.id],
    });

    const results = await caller.decision.getInstanceResults({ instanceId });
    expect(
      results.items.map(({ id, selectionRank, rankPoints }) => ({
        id,
        selectionRank,
        rankPoints,
      })),
    ).toEqual([
      { id: a.id, selectionRank: 1, rankPoints: 10 },
      { id: c.id, selectionRank: 4, rankPoints: 3 },
      { id: d.id, selectionRank: null, rankPoints: null },
    ]);

    // d sits past this page, and still keeps the result from reading as
    // counted by points alone.
    const firstPage = await caller.decision.getInstanceResults({
      instanceId,
      limit: 2,
    });
    expect(firstPage.items.map(({ id }) => id)).toEqual([a.id, c.id]);
    expect(firstPage.total).toBe(3);
    expect(firstPage.isCountedByPoints).toBe(false);

    // Confirmed: the list is the admin's now, so the count is not offered.
    const confirmed = await caller.decision.listSelectionCandidates({
      processInstanceId: instanceId,
    });
    expect(confirmed.selectionCount).toEqual([]);
  });

  it('follows a chosen sort order instead of the held count', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await seedRankedBudgetVoting(
      testData,
      task.id,
    );
    await setPhaseBudgets(instanceId, { submission: 1, voting: 1000 });
    await holdPhaseSelection(instanceId, 'voting');
    await callAdvancePhase(
      { setup, dbInstance: await reloadInstance(instanceId) },
      { fromPhaseId: 'voting', toPhaseId: 'results' },
    );

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const [oldest, newest] = await Promise.all([
      caller.decision.listSelectionCandidates({
        processInstanceId: instanceId,
        sortOrder: 'oldest',
      }),
      caller.decision.listSelectionCandidates({
        processInstanceId: instanceId,
        sortOrder: 'newest',
      }),
    ]);

    const createdAt = oldest.items.map((item) => item.createdAt ?? '');
    expect(createdAt).toEqual([...createdAt].sort());
    expect(newest.items.map(({ id }) => id)).toEqual(
      oldest.items.map(({ id }) => id).reverse(),
    );
    // The count itself still comes back for the columns.
    expect(oldest.selectionCount).toHaveLength(4);
  });

  it('fails the transition when the departing phase has no budget setting', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await seedRankedBudgetVoting(
      testData,
      task.id,
    );
    await setPhaseBudgets(instanceId, { submission: 1 });

    await expect(
      callAdvancePhase(
        { setup, dbInstance: await reloadInstance(instanceId) },
        { fromPhaseId: 'voting', toPhaseId: 'results' },
      ),
    ).rejects.toThrow(/budget/);

    const untouched = await reloadInstance(instanceId);
    expect(untouched.currentStateId).toBe('voting');
    const [history] = await db
      .select({ id: stateTransitionHistory.id })
      .from(stateTransitionHistory)
      .where(
        and(
          eq(stateTransitionHistory.processInstanceId, instanceId),
          eq(stateTransitionHistory.fromStateId, 'voting'),
        ),
      );
    expect(history).toBeUndefined();
  });

  it('leaves transitionData untouched when the departing phase has no pipeline', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaMissingPipeline,
    });
    const instanceId = setup.instance.instance.id;

    const result = await callAdvancePhase(
      { setup, dbInstance: await reloadInstance(instanceId) },
      { fromPhaseId: 'submission', toPhaseId: 'review' },
    );

    expect(result.conflict).toBe(false);
    if (result.conflict) {
      throw new Error('unreachable');
    }
    const [transition] = await db
      .select({ transitionData: stateTransitionHistory.transitionData })
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.id, result.transitionHistoryId));
    expect(transition?.transitionData).toEqual({});
  });

  it('refuses to advance a phase whose inbound selection still awaits approval', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaWithThreePhasesAndPipelines,
    });
    const instanceId = setup.instance.instance.id;
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Held ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    await holdPhaseSelection(instanceId, 'submission');
    const reload = async () => {
      const row = await db.query.processInstances.findFirst({
        where: { id: instanceId },
      });
      if (!row) {
        throw new Error('Failed to reload instance');
      }
      return row;
    };

    const held = await callAdvancePhase(
      { setup, dbInstance: await reload() },
      { fromPhaseId: 'submission', toPhaseId: 'review' },
    );
    expect(held.conflict).toBe(false);

    await expect(
      callAdvancePhase(
        { setup, dbInstance: await reload() },
        { fromPhaseId: 'review', toPhaseId: 'final' },
      ),
    ).rejects.toThrow(/awaits approval/);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });

    const advanced = await callAdvancePhase(
      { setup, dbInstance: await reload() },
      { fromPhaseId: 'review', toPhaseId: 'final' },
    );
    expect(advanced.conflict).toBe(false);
  });

  it('lets an admin confirm a held selection with nothing in it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaWithThreePhasesAndPipelines,
    });
    const instanceId = setup.instance.instance.id;
    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Held ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    await holdPhaseSelection(instanceId, 'submission');
    const reload = async () => {
      const row = await db.query.processInstances.findFirst({
        where: { id: instanceId },
      });
      if (!row) {
        throw new Error('Failed to reload instance');
      }
      return row;
    };

    const held = await callAdvancePhase(
      { setup, dbInstance: await reload() },
      { fromPhaseId: 'submission', toPhaseId: 'review' },
    );
    if (held.conflict) {
      throw new Error('unreachable');
    }

    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [],
    });

    // The held picks are gone and the phase moves on with nothing in it.
    expect(
      await db.query.decisionTransitionProposals.findMany({
        where: { transitionHistoryId: held.transitionHistoryId },
      }),
    ).toEqual([]);
    const advanced = await callAdvancePhase(
      { setup, dbInstance: await reload() },
      { fromPhaseId: 'review', toPhaseId: 'final' },
    );
    expect(advanced.conflict).toBe(false);
  });

  it('ignores a hold added after the transition attached on its own', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaWithThreePhasesAndPipelines,
    });
    const instanceId = setup.instance.instance.id;
    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Attached ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    const reload = async () => {
      const row = await db.query.processInstances.findFirst({
        where: { id: instanceId },
      });
      if (!row) {
        throw new Error('Failed to reload instance');
      }
      return row;
    };

    // The pipeline attaches on its own; a hold set afterwards is not retroactive.
    const attached = await callAdvancePhase(
      { setup, dbInstance: await reload() },
      { fromPhaseId: 'submission', toPhaseId: 'review' },
    );
    expect(attached.conflict).toBe(false);
    if (attached.conflict) {
      throw new Error('unreachable');
    }
    expect(attached.selectedProposalIds).toHaveLength(1);
    await holdPhaseSelection(instanceId, 'submission');

    const advanced = await callAdvancePhase(
      { setup, dbInstance: await reload() },
      { fromPhaseId: 'review', toPhaseId: 'final' },
    );
    expect(advanced.conflict).toBe(false);
  });

  it('does not hold an empty selection', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaWithPipeline,
    });
    const instanceId = setup.instance.instance.id;
    await holdPhaseSelection(instanceId, 'submission');
    const dbInstance = await db.query.processInstances.findFirst({
      where: { id: instanceId },
    });
    if (!dbInstance) {
      throw new Error('Failed to reload instance');
    }

    const result = await callAdvancePhase(
      { setup, dbInstance },
      { fromPhaseId: 'submission', toPhaseId: 'review' },
    );

    expect(result.conflict).toBe(false);
    if (result.conflict) {
      throw new Error('unreachable');
    }
    expect(result.selectedProposalIds).toHaveLength(0);
    expect(result.selectionAwaitingApproval).toBe(false);
  });

  it('starts a new visit when a reverted phase is entered again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaWithPipeline,
    });
    const instanceId = setup.instance.instance.id;
    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Reverted ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    await holdPhaseSelection(instanceId, 'submission');
    const reload = async () => {
      const row = await db.query.processInstances.findFirst({
        where: { id: instanceId },
      });
      if (!row) {
        throw new Error('Failed to reload instance');
      }
      return row;
    };
    const selectionStatus = async () =>
      resolveManualSelectionStatus({
        instance: await resolvePhases({ instance: await reload() }),
      });
    const advance = async () =>
      callAdvancePhase(
        { setup, dbInstance: await reload() },
        { fromPhaseId: 'submission', toPhaseId: 'review' },
      );

    expect(await advance()).toMatchObject({
      conflict: false,
      selectionAwaitingApproval: true,
    });
    const firstVisit = (await selectionStatus()).inboundTransitionId;
    if (!firstVisit) {
      throw new Error('Expected an inbound transition');
    }

    await revertPhase({ instanceId, fromPhaseId: 'review' });

    expect(
      await db.query.decisionTransitionProposals.findMany({
        where: { transitionHistoryId: firstVisit },
      }),
    ).toEqual([]);
    expect(await selectionStatus()).toEqual({
      selectionsAreConfirmed: true,
      inboundTransitionId: null,
    });

    await advance();
    const secondVisit = await selectionStatus();
    expect(secondVisit.selectionsAreConfirmed).toBe(false);
    expect(secondVisit.inboundTransitionId).toEqual(expect.any(String));
    expect(secondVisit.inboundTransitionId).not.toBe(firstVisit);
  });

  it('holds the selection for the admin when the departing phase needs approval', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaWithPipeline,
    });
    const instanceId = setup.instance.instance.id;
    const createSubmitted = (key: string) =>
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `Proposal ${key} ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      });
    const [first] = await Promise.all([
      createSubmitted('first'),
      createSubmitted('second'),
      createSubmitted('third'),
    ]);
    await holdPhaseSelection(instanceId, 'submission');
    const dbInstance = await db.query.processInstances.findFirst({
      where: { id: instanceId },
    });
    if (!dbInstance) {
      throw new Error('Failed to reload instance');
    }

    const result = await callAdvancePhase(
      { setup, dbInstance },
      { fromPhaseId: 'submission', toPhaseId: 'review' },
    );

    expect(result.conflict).toBe(false);
    if (result.conflict) {
      throw new Error('unreachable');
    }
    // The limit(2) pipeline attached two, held until the admin confirms.
    expect(result.selectionAwaitingApproval).toBe(true);
    expect(result.selectedProposalIds).toHaveLength(2);
    const attachedBefore = await db
      .select({ proposalId: decisionTransitionProposals.proposalId })
      .from(decisionTransitionProposals)
      .where(
        eq(
          decisionTransitionProposals.transitionHistoryId,
          result.transitionHistoryId,
        ),
      );
    expect(attachedBefore).toHaveLength(2);
    // Held attachments are not in the phase yet.
    await expect(
      getProposalIdsForPhase({
        instance: { ...dbInstance, currentStateId: 'review' },
        db,
      }),
    ).resolves.toEqual([]);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const candidates = await caller.decision.listSelectionCandidates({
      processInstanceId: instanceId,
    });
    expect(candidates.totalCandidates).toBe(3);
    expect(candidates.pipelinePickIds).toHaveLength(2);

    // The admin's list replaces the held selection.
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [first.id],
    });

    const attachedAfter = await db
      .select({ proposalId: decisionTransitionProposals.proposalId })
      .from(decisionTransitionProposals)
      .where(
        eq(
          decisionTransitionProposals.transitionHistoryId,
          result.transitionHistoryId,
        ),
      );
    expect(attachedAfter.map(({ proposalId }) => proposalId)).toEqual([
      first.id,
    ]);
    const transition = await db.query.stateTransitionHistory.findFirst({
      where: { id: result.transitionHistoryId },
      columns: { selectionConfirmedAt: true },
    });
    expect(transition?.selectionConfirmedAt).not.toBeNull();
    await expect(
      getProposalIdsForPhase({
        instance: { ...dbInstance, currentStateId: 'review' },
        db,
      }),
    ).resolves.toEqual([first.id]);
  });
});

const outboxRowsForInstance = (instanceId: string) =>
  db
    .select({ eventName: eventOutbox.eventName, payload: eventOutbox.payload })
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'processInstanceId' = ${instanceId}`);

describe.concurrent('advancePhase outbox write', () => {
  it('writes a decision/phase-transitioned row with the advance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);

    const result = await callAdvancePhase(loaded, {
      fromPhaseId: 'initial',
      toPhaseId: 'final',
    });
    if (result.conflict) {
      throw new Error('Expected the advance to succeed');
    }

    expect(await outboxRowsForInstance(loaded.dbInstance.id)).toEqual([
      {
        eventName: Events.phaseTransitioned.name,
        payload: {
          processInstanceId: loaded.dbInstance.id,
          fromPhaseId: 'initial',
          toPhaseId: 'final',
          transitionHistoryId: result.transitionHistoryId,
        },
      },
    ]);
  });

  it('writes no row on a conflict', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const loaded = await loadPublishedInstance(testData);

    const result = await callAdvancePhase(loaded, {
      fromPhaseId: 'final',
      toPhaseId: 'initial',
    });

    expect(result.conflict).toBe(true);
    expect(await outboxRowsForInstance(loaded.dbInstance.id)).toEqual([]);
  });

  it('writes no row while the selection is held, and a confirmed row once the admin confirms it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: schemaWithThreePhasesAndPipelines,
    });
    const instanceId = setup.instance.instance.id;
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Held ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    await holdPhaseSelection(instanceId, 'submission');

    const held = await callAdvancePhase(
      { setup, dbInstance: await reloadInstance(instanceId) },
      { fromPhaseId: 'submission', toPhaseId: 'review' },
    );
    if (held.conflict || !held.selectionAwaitingApproval) {
      throw new Error('Expected the advance to hold its selection');
    }
    expect(await outboxRowsForInstance(instanceId)).toEqual([]);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.submitManualSelection({
      processInstanceId: instanceId,
      proposalIds: [proposal.id],
    });

    expect(await outboxRowsForInstance(instanceId)).toEqual([
      {
        eventName: Events.manualSelectionsConfirmed.name,
        payload: {
          processInstanceId: instanceId,
          fromPhaseId: 'submission',
          toPhaseId: 'review',
          transitionHistoryId: held.transitionHistoryId,
        },
      },
    ]);
  });
});

/**
 * A published ranked-budget instance in its voting phase with four priced
 * proposals (a 400, b 500, c 100, d 300) and two ballots: [a, b, c, d] and
 * [a, b, d], so the points are a 10, b 8, d 5, c 3.
 */
async function seedRankedBudgetVoting(
  testData: TestDecisionsDataManager,
  taskId: string,
) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: schemaWithRankedBudgetPipeline,
  });
  const instanceId = setup.instance.instance.id;

  const createCostedProposal = async (key: string, amount: number) => {
    const budget = { amount, currency: 'USD' };
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `Proposal ${key} ${taskId}`, budget },
      status: ProposalStatus.SUBMITTED,
    });
    const { collaborationDocId } = parseProposalData(proposal.proposalData);
    if (!collaborationDocId) {
      throw new Error(`Proposal ${key} has no collaboration document`);
    }
    // Costs are priced from the live document, so it must carry the budget.
    mockCollab.setDocFragments(collaborationDocId, {
      title: `Proposal ${key} ${taskId}`,
      budget: JSON.stringify(budget),
    });
    return proposal;
  };
  const [a, b, c, d] = await Promise.all([
    createCostedProposal('a', 400),
    createCostedProposal('b', 500),
    createCostedProposal('c', 100),
    createCostedProposal('d', 300),
  ]);

  const toVoting = await callAdvancePhase(
    { setup, dbInstance: await reloadInstance(instanceId) },
    { fromPhaseId: 'submission', toPhaseId: 'voting' },
  );
  expect(toVoting.conflict).toBe(false);

  const member = await testData.createMemberUser({
    organization: setup.organization,
    instanceProfileIds: [setup.instance.profileId],
  });
  const [ownerCaller, memberCaller] = await Promise.all([
    createAuthenticatedCaller(setup.userEmail),
    createAuthenticatedCaller(member.email),
  ]);
  await ownerCaller.decision.submitVote({
    processInstanceId: instanceId,
    selectedProposalIds: [a.id, b.id, c.id, d.id],
  });
  await memberCaller.decision.submitVote({
    processInstanceId: instanceId,
    selectedProposalIds: [a.id, b.id, d.id],
  });

  return { setup, instanceId, a, b, c, d };
}

/** Writes a `budget` setting on each named phase of the instance. */
async function setPhaseBudgets(
  instanceId: string,
  budgets: Record<string, number>,
) {
  for (const [phaseId, budget] of Object.entries(budgets)) {
    await patchPhaseData(instanceId, phaseId, { settings: { budget } });
  }
}
