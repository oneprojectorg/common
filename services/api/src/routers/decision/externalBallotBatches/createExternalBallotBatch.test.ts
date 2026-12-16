import { mockCollab } from '@op/collab/testing';
import { parseProposalData } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  processInstances,
  processPhases,
  profiles,
  stateTransitionHistory,
} from '@op/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import {
  INSIDE_DISTRICT_FIVE,
  INSIDE_DISTRICT_SEVEN,
  externalBallotBatchGatingCells,
  createBallotDistricts,
  createBallotMemberCaller,
  setupBallotDecision,
} from '../../../test/helpers/externalBallotBatchTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const THREE_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Rec center hours', budget: 240_000 },
  { title: 'Tree planting', budget: 150_000 },
];

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// What a revert and a new advance into the phase can leave.
const setSelectionConfirmedAt = (
  tx: Transaction,
  instanceId: string,
  selectionConfirmedAt: Date | null,
) =>
  tx
    .update(stateTransitionHistory)
    .set({ selectionConfirmedAt })
    .where(
      and(
        eq(stateTransitionHistory.processInstanceId, instanceId),
        eq(stateTransitionHistory.toStateId, 'voting'),
      ),
    );

const readBatches = (instanceId: string) =>
  db.query.decisionExternalBallotBatches.findMany({
    where: { processInstanceId: instanceId },
    orderBy: { firstBallotNumber: 'asc' },
  });

describeDecisionAccessTierGating(
  'createExternalBallotBatch',
  externalBallotBatchGatingCells((caller, { instanceId }) =>
    caller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 1,
    }),
  ),
);

describe.concurrent('createExternalBallotBatch', () => {
  it('refuses a member who does not administer the decision and takes no ballot number', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.createExternalBallotBatch({
        processInstanceId: decision.instanceId,
        locale: 'en',
        count: 10,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(await readBatches(decision.instanceId)).toEqual([]);
  });

  it('numbers the ballots of each batch after the last batch and stores what they show', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, proposals, adminCaller } =
      await setupBallotDecision(testData, {
        proposals: THREE_PROPOSALS,
        budget: 1_000_000,
      });

    const first = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'es',
      count: 50,
    });
    const second = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 1,
    });

    expect(first.batch).toMatchObject({
      processInstanceId: instanceId,
      firstBallotNumber: 1,
      lastBallotNumber: 50,
      categoryName: null,
      locale: 'es',
    });
    expect(second.batch).toMatchObject({
      firstBallotNumber: 51,
      lastBallotNumber: 51,
      locale: 'en',
    });

    const decisionProfile = await db.query.profiles.findFirst({
      where: { id: setup.instance.profileId },
      columns: { name: true, slug: true },
    });
    expect(first.snapshot).toEqual({
      decisionName: decisionProfile?.name,
      categoryName: null,
      isRanked: true,
      // Five ranks are allowed, but the ballot has three proposals to rank.
      rankCount: 3,
      rankPoints: [5, 4, 3],
      budget: '$1,000,000',
      voterBudget: null,
      proposals: [
        {
          id: proposals[0]?.id,
          shortCode: 101,
          title: 'Crosswalk lighting',
          cost: '$85,000',
        },
        {
          id: proposals[1]?.id,
          shortCode: 102,
          title: 'Rec center hours',
          cost: '$240,000',
        },
        {
          id: proposals[2]?.id,
          shortCode: 103,
          title: 'Tree planting',
          cost: '$150,000',
        },
      ],
    });
    // The test setup mocks the app's base URL away, so only the path is fixed.
    expect(first.decisionUrl).toMatch(
      new RegExp(`/decisions/${decisionProfile?.slug}$`),
    );
    expect(first.logoUrl).toBeNull();

    const admin = await db.query.users.findFirst({
      where: { authUserId: setup.user.id },
      columns: { profileId: true },
    });
    const [storedFirst, storedSecond] = await readBatches(instanceId);
    expect(storedFirst).toMatchObject({
      id: first.batch.id,
      phaseId: 'voting',
      taxonomyTermId: null,
      locale: 'es',
      firstBallotNumber: 1,
      lastBallotNumber: 50,
      snapshot: first.snapshot,
      issuedByProfileId: admin?.profileId,
    });
    expect(first.batch.issuedByProfileId).toBe(admin?.profileId);
    expect(storedSecond?.id).toBe(second.batch.id);
  });

  it('gives batches created at the same time ranges that do not overlap', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
    });
    const counts = [7, 3, 20, 1, 12];

    const created = await Promise.all(
      counts.map((count) =>
        adminCaller.decision.createExternalBallotBatch({
          processInstanceId: instanceId,
          locale: 'en',
          count,
        }),
      ),
    );

    const total = counts.reduce((sum, count) => sum + count, 0);
    const numbers = created.flatMap(({ batch }) =>
      Array.from(
        { length: batch.lastBallotNumber - batch.firstBallotNumber + 1 },
        (_, index) => batch.firstBallotNumber + index,
      ),
    );
    expect(
      created.map(
        ({ batch }) => batch.lastBallotNumber - batch.firstBallotNumber + 1,
      ),
    ).toEqual(counts);
    expect(new Set(numbers).size).toBe(total);
    expect(Math.min(...numbers)).toBe(1);
    expect(Math.max(...numbers)).toBe(total);
  });

  it('keeps the issued list when a proposal is edited after the issue', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, proposals, adminCaller } = await setupBallotDecision(
      testData,
      { proposals: THREE_PROPOSALS },
    );
    const created = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 2,
    });

    const edited = proposals[0];
    if (!edited) {
      throw new Error('The decision has no proposal to edit');
    }
    const { collaborationDocId } = parseProposalData(edited.proposalData);
    if (!collaborationDocId) {
      throw new Error('The proposal has no collaboration document');
    }
    await db
      .update(profiles)
      .set({ name: 'Crosswalk lighting, phase two' })
      .where(eq(profiles.id, edited.profileId));
    mockCollab.setDocFragments(collaborationDocId, {
      title: 'Crosswalk lighting, phase two',
      budget: JSON.stringify({ amount: 99_000, currency: 'USD' }),
    });

    const [stored] = await readBatches(instanceId);
    expect(stored?.snapshot).toEqual(created.snapshot);
    expect(stored?.snapshot.proposals[0]).toMatchObject({
      title: 'Crosswalk lighting',
      cost: '$85,000',
    });
    // The live ballot did change, so the stored list is a copy and not a view.
    const preview = await adminCaller.decision.getExternalBallotPreview({
      processInstanceId: instanceId,
    });
    expect(preview.proposals[0]).toMatchObject({
      title: 'Crosswalk lighting, phase two',
      cost: '$99,000',
    });
  });

  it('refuses while the selection into the voting phase awaits approval', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      needsApproval: true,
    });

    await expect(
      adminCaller.decision.createExternalBallotBatch({
        processInstanceId: instanceId,
        locale: 'en',
        count: 5,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ExternalBallotUnavailableError',
        blocker: 'selection_unconfirmed',
        statusCode: 409,
      },
    });

    expect(await readBatches(instanceId)).toEqual([]);
  });

  it.for([
    {
      blocker: 'not_enabled',
      when: 'the voting phase does not allow external ballots',
      options: { externalBallots: false },
      status: ProcessStatus.PUBLISHED,
    },
    {
      blocker: 'not_enabled',
      when: 'the current phase does not allow external ballots',
      options: { advance: false },
      status: ProcessStatus.PUBLISHED,
    },
    {
      blocker: 'not_published',
      when: 'the decision is cancelled',
      options: {},
      status: ProcessStatus.CANCELLED,
    },
  ] as const)(
    'refuses with $blocker when $when and takes no ballot number',
    async ({ blocker, options, status }, { task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId, adminCaller } = await setupBallotDecision(testData, {
        proposals: THREE_PROPOSALS,
        ...options,
      });
      await db
        .update(processInstances)
        .set({ status })
        .where(eq(processInstances.id, instanceId));

      await expect(
        adminCaller.decision.createExternalBallotBatch({
          processInstanceId: instanceId,
          locale: 'en',
          count: 5,
        }),
      ).rejects.toMatchObject({
        cause: { name: 'ExternalBallotUnavailableError', blocker },
      });

      expect(await readBatches(instanceId)).toEqual([]);
    },
  );

  it('issues a ballot without ranks for a phase that neither ranks nor limits its votes', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      ranked: false,
      maxVotesPerMember: null,
    });

    const { batch, snapshot } =
      await adminCaller.decision.createExternalBallotBatch({
        processInstanceId: instanceId,
        locale: 'en',
        count: 2,
      });

    // A voter can mark each of the three proposals, and no mark has a rank.
    expect(snapshot).toMatchObject({
      isRanked: false,
      rankCount: 3,
      rankPoints: null,
    });
    const [stored] = await readBatches(instanceId);
    expect(stored).toMatchObject({ id: batch.id, snapshot });
  });

  it.for([
    {
      change: 'the selection stops being confirmed',
      apply: (tx: Transaction, instanceId: string) =>
        setSelectionConfirmedAt(tx, instanceId, null),
      cause: {
        name: 'ExternalBallotUnavailableError',
        blocker: 'selection_unconfirmed',
      },
    },
    {
      change: 'the selection is confirmed again',
      apply: (tx: Transaction, instanceId: string) =>
        setSelectionConfirmedAt(
          tx,
          instanceId,
          new Date('2031-01-01T00:00:00.000Z'),
        ),
      cause: { name: 'ConflictError', statusCode: 409 },
    },
    {
      change: 'the vote limit of the phase changes',
      apply: (tx: Transaction, instanceId: string) =>
        tx
          .update(processPhases)
          .set({
            data: sql`jsonb_set(${processPhases.data}, '{rules,voting,maxVotesPerMember}', '1')`,
          })
          .where(
            and(
              eq(processPhases.processInstanceId, instanceId),
              sql`${processPhases.data}->>'phaseId' = 'voting'`,
            ),
          ),
      cause: { name: 'ConflictError', statusCode: 409 },
    },
    {
      change: 'the decision is cancelled',
      apply: (tx: Transaction, instanceId: string) =>
        tx
          .update(processInstances)
          .set({ status: ProcessStatus.CANCELLED })
          .where(eq(processInstances.id, instanceId)),
      cause: {
        name: 'ExternalBallotUnavailableError',
        blocker: 'not_published',
      },
    },
  ])(
    'refuses when $change while the issue waits for the decision',
    async ({ apply, cause }, { task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId, adminCaller } = await setupBallotDecision(testData, {
        proposals: THREE_PROPOSALS,
      });

      const { issuing } = await db.transaction(async (tx) => {
        await tx
          .select({ id: processInstances.id })
          .from(processInstances)
          .where(eq(processInstances.id, instanceId))
          .for('update');
        const issuing = adminCaller.decision
          .createExternalBallotBatch({
            processInstanceId: instanceId,
            locale: 'en',
            count: 5,
          })
          .then(
            (created) => ({ created, error: undefined }),
            (error: unknown) => ({ created: undefined, error }),
          );
        // The issue has built its ballot once it waits on this lock.
        await vi.waitFor(
          async () => {
            const [row] = await tx.execute<{ waiting: number }>(
              sql`select count(*)::int as waiting from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))`,
            );
            expect(row?.waiting).toBeGreaterThan(0);
          },
          { timeout: 10_000, interval: 50 },
        );
        await apply(tx, instanceId);

        return { issuing };
      });

      expect(await issuing).toMatchObject({
        created: undefined,
        error: { cause },
      });
      expect(await readBatches(instanceId)).toEqual([]);
    },
  );

  it('refuses a ballot that has no proposals', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: [],
    });

    await expect(
      adminCaller.decision.createExternalBallotBatch({
        processInstanceId: instanceId,
        locale: 'en',
        count: 5,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ExternalBallotUnavailableError',
        blocker: 'no_proposals',
      },
    });
    expect(await readBatches(instanceId)).toEqual([]);
  });

  it('issues the ballot of one category when the phase has a ballot for each', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    let districts:
      | Awaited<ReturnType<typeof createBallotDistricts>>
      | undefined;
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      enrolment: { attestation: 'I live in the district.', boundary: true },
      budget: 1_000_000,
      beforeProposals: async ({ profileId }) => {
        districts = await createBallotDistricts({
          profileId,
          label: task.id,
          onTestFinished,
        });
      },
      proposals: [
        {
          title: 'Crosswalk lighting',
          budget: 85_000,
          location: INSIDE_DISTRICT_FIVE,
        },
        {
          title: 'Rec center hours',
          budget: 240_000,
          location: INSIDE_DISTRICT_SEVEN,
        },
        {
          title: 'Tree planting',
          budget: 150_000,
          location: INSIDE_DISTRICT_FIVE,
        },
      ],
    });
    if (!districts) {
      throw new Error('The districts were not created');
    }

    const created = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      taxonomyTermId: districts.five.id,
      locale: 'en',
      count: 4,
    });

    expect(created.batch.categoryName).toBe(districts.five.name);
    expect(created.snapshot).toMatchObject({
      categoryName: districts.five.name,
      rankCount: 2,
      rankPoints: [5, 4],
      // The pipeline spends one budget over every category; the ballot states that total.
      budget: '$1,000,000',
    });
    expect(
      created.snapshot.proposals.map(({ shortCode, title }) => [
        shortCode,
        title,
      ]),
    ).toEqual([
      [101, 'Crosswalk lighting'],
      [103, 'Tree planting'],
    ]);
    const [stored] = await readBatches(instanceId);
    expect(stored?.taxonomyTermId).toBe(districts.five.id);

    await expect(
      adminCaller.decision.createExternalBallotBatch({
        processInstanceId: instanceId,
        locale: 'en',
        count: 4,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    expect(await readBatches(instanceId)).toHaveLength(1);
  });

  it('refuses a category when the phase has one ballot for the whole decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    let districts:
      | Awaited<ReturnType<typeof createBallotDistricts>>
      | undefined;
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      beforeProposals: async ({ profileId }) => {
        districts = await createBallotDistricts({
          profileId,
          label: task.id,
          onTestFinished,
        });
      },
      proposals: [
        { title: 'Crosswalk lighting', location: INSIDE_DISTRICT_FIVE },
      ],
    });
    if (!districts) {
      throw new Error('The districts were not created');
    }

    await expect(
      adminCaller.decision.createExternalBallotBatch({
        processInstanceId: instanceId,
        taxonomyTermId: districts.five.id,
        locale: 'en',
        count: 1,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    expect(await readBatches(instanceId)).toEqual([]);
  });

  it('accepts 500 ballots in one batch and refuses a count outside 1 to 500', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
    });

    for (const count of [0, 501, 2.5]) {
      await expect(
        adminCaller.decision.createExternalBallotBatch({
          processInstanceId: instanceId,
          locale: 'en',
          count,
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(await readBatches(instanceId)).toEqual([]);

    const created = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 500,
    });

    expect(created.batch).toMatchObject({
      firstBallotNumber: 1,
      lastBallotNumber: 500,
    });
  });
});
