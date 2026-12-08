import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { objectsInStorage, profiles } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  INSIDE_DISTRICT_FIVE,
  externalBallotBatchGatingCells,
  createBallotDistricts,
  createBallotMemberCaller,
  setupBallotDecision,
} from '../../../test/helpers/externalBallotBatchTestUtils';
import { describeDecisionAccessTierGating } from '../../../test/helpers/gating/decision';

const TWO_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Rec center hours', budget: 240_000 },
];

describeDecisionAccessTierGating(
  'getExternalBallotOptions',
  externalBallotBatchGatingCells((caller, { instanceId }) =>
    caller.decision.getExternalBallotOptions({ processInstanceId: instanceId }),
  ),
);

describe.concurrent('getExternalBallotOptions', () => {
  it('refuses a member who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupBallotDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const memberCaller = await createBallotMemberCaller(testData, decision);

    await expect(
      memberCaller.decision.getExternalBallotOptions({
        processInstanceId: decision.instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('offers an issue with the next ballot number, which follows the last batch', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, adminCaller } = await setupBallotDecision(
      testData,
      { proposals: TWO_PROPOSALS },
    );
    const decisionProfile = await db.query.profiles.findFirst({
      where: { id: setup.instance.profileId },
      columns: { slug: true },
    });

    const before = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });
    await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 3,
    });
    const after = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });

    expect(before).toEqual({
      blocker: null,
      categories: [],
      isCategoryRequired: false,
      nextBallotNumber: 1,
      maxBallotCount: 500,
      logoUrl: null,
      decisionUrl: expect.stringMatching(
        // The test setup mocks the app's base URL away, so only the path is fixed.
        new RegExp(`/decisions/${decisionProfile?.slug}$`),
      ),
    });
    expect(after.nextBallotNumber).toBe(4);
  });

  it('gives the avatar of the profile that owns the decision as the logo', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: TWO_PROPOSALS,
    });
    const instance = await db.query.processInstances.findFirst({
      where: { id: instanceId },
      columns: { ownerProfileId: true },
    });
    if (!instance?.ownerProfileId) {
      throw new Error('The decision has no owner profile');
    }
    const [avatar] = await db
      .insert(objectsInStorage)
      .values({
        bucketId: 'assets',
        name: `external-ballot-test/${instanceId}`,
      })
      .returning();
    if (!avatar) {
      throw new Error('The avatar was not stored');
    }
    await db
      .update(profiles)
      .set({ avatarImageId: avatar.id })
      .where(eq(profiles.id, instance.ownerProfileId));

    const result = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });

    expect(result.logoUrl).toBe(`/assets/external-ballot-test/${instanceId}`);
  });

  it.for([
    {
      blocker: 'not_voting_phase',
      when: 'the decision is not in a voting phase',
      options: { advance: false },
    },
    {
      blocker: 'not_enabled',
      when: 'the voting phase does not allow external ballots',
      options: { externalBallots: false },
    },
    {
      blocker: 'selection_unconfirmed',
      when: 'the selection into the voting phase awaits approval',
      options: { needsApproval: true },
    },
    {
      blocker: 'rank_limit_missing',
      when: 'the voting phase sets no limit on the votes of a member',
      options: { maxVotesPerMember: null },
    },
  ] as const)(
    'names $blocker when $when',
    async ({ blocker, options }, { task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId, adminCaller } = await setupBallotDecision(testData, {
        proposals: TWO_PROPOSALS,
        ...options,
      });

      const result = await adminCaller.decision.getExternalBallotOptions({
        processInstanceId: instanceId,
      });

      expect(result.blocker).toBe(blocker);
    },
  );

  it('names no_proposals when the ballot is empty', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: [],
    });

    const result = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });

    expect(result.blocker).toBe('no_proposals');
  });

  it('lists the categories a voter can be enrolled in, with the proposals on the ballot of each', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    let districts:
      | Awaited<ReturnType<typeof createBallotDistricts>>
      | undefined;
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      enrolment: { attestation: 'I live in the district.', boundary: true },
      beforeProposals: async ({ profileId }) => {
        districts = await createBallotDistricts({
          profileId,
          label: task.id,
          onTestFinished,
        });
      },
      proposals: [
        { title: 'Crosswalk lighting', location: INSIDE_DISTRICT_FIVE },
        { title: 'Tree planting', location: INSIDE_DISTRICT_FIVE },
      ],
    });
    if (!districts) {
      throw new Error('The districts were not created');
    }

    const result = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });

    expect(result).toMatchObject({
      blocker: null,
      isCategoryRequired: true,
      categories: [
        { ...districts.five, proposalCount: 2 },
        { ...districts.seven, proposalCount: 0 },
      ],
    });
  });
});
