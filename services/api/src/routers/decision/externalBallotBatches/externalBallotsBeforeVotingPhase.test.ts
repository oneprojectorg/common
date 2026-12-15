import {
  TestDecisionsDataManager,
  openDevelopWindow,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import { createCategoryDevelopReviewer } from '../../../test/helpers/categoryDevelopTestUtils';
import { seedTwoCategories } from '../../../test/helpers/categoryTestUtils';
import { setupBallotDecision } from '../../../test/helpers/externalBallotBatchTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const THREE_PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Rec center hours', budget: 240_000 },
  { title: 'Tree planting' },
];

describe.concurrent('external ballots in a phase that takes no votes', () => {
  it('issues the ballot of the next voting phase, from the proposals of the develop phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      hasDevelopPhase: true,
      printPhaseIds: ['develop'],
      maxVotesPerMember: 2,
      budget: 500_000,
    });

    const options = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });
    const { batch, snapshot } =
      await adminCaller.decision.createExternalBallotBatch({
        processInstanceId: instanceId,
        locale: 'en',
        count: 10,
      });

    expect(options.blocker).toBeNull();
    // The ranks, the points and the budget are rules of the voting phase.
    expect(snapshot).toMatchObject({
      isRanked: true,
      rankCount: 2,
      rankPoints: [5, 4],
      budget: '$500,000',
    });
    expect(
      snapshot.proposals.map(({ shortCode, title, cost }) => [
        shortCode,
        title,
        cost,
      ]),
    ).toEqual([
      [101, 'Crosswalk lighting', '$85,000'],
      [102, 'Rec center hours', '$240,000'],
      [103, 'Tree planting', null],
    ]);

    const stored = await db.query.decisionExternalBallotBatches.findFirst({
      where: { id: batch.id },
      columns: { phaseId: true, firstBallotNumber: true },
    });
    expect(stored).toEqual({ phaseId: 'voting', firstBallotNumber: 1 });
  });

  it('prints the entries that the develop phase published, not the proposals they were developed from', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, proposals, adminCaller } =
      await setupBallotDecision(testData, {
        proposals: [{ title: 'Crosswalk lighting' }],
        hasDevelopPhase: true,
        printPhaseIds: ['develop'],
      });
    const [source] = proposals;
    const [{ terms }] = await Promise.all([
      seedTwoCategories(onTestFinished),
      openDevelopWindow({ instanceId }),
    ]);
    const [term] = terms;
    if (!source || !term) {
      throw new Error('Expected a source proposal and a category term');
    }
    const developer = await createCategoryDevelopReviewer({
      testData,
      setup,
      rows: [{ taxonomyTermId: term.id, phaseId: 'develop' }],
    });
    const developerCaller = await createAuthenticatedCaller(developer.email);
    const entry = await developerCaller.decision.createDevelopedProposal({
      processInstanceId: instanceId,
      sourceProposalIds: [source.id],
      proposalData: { title: 'Crosswalk lighting on Main Street' },
    });
    testData.trackProfileForCleanup(entry.profileId);
    await developerCaller.decision.submitDevelopedProposal({
      proposalId: entry.id,
    });
    await developerCaller.decision.confirmCategoryDevelopment({
      processInstanceId: instanceId,
    });
    await adminCaller.decision.publishDevelopedProposals({
      processInstanceId: instanceId,
    });

    const preview = await adminCaller.decision.getExternalBallotPreview({
      processInstanceId: instanceId,
    });

    expect(preview.proposals.map(({ id, title }) => [id, title])).toEqual([
      [entry.id, 'Crosswalk lighting on Main Street'],
    ]);
  });

  it('refuses while the proposals of the develop phase are still developed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      hasDevelopPhase: true,
      printPhaseIds: ['develop'],
    });
    await openDevelopWindow({ instanceId });

    const options = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });

    expect(options.blocker).toBe('selection_unconfirmed');
    await expect(
      adminCaller.decision.createExternalBallotBatch({
        processInstanceId: instanceId,
        locale: 'en',
        count: 1,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ExternalBallotUnavailableError',
        blocker: 'selection_unconfirmed',
      },
    });
  });

  it('refuses in a develop phase that does not allow external ballots, also when the voting phase does', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      hasDevelopPhase: true,
    });

    const options = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });

    expect(options.blocker).toBe('not_enabled');
  });

  it('issues the ballot of the voting phase in a submission phase that allows external ballots', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, adminCaller } = await setupBallotDecision(testData, {
      proposals: THREE_PROPOSALS,
      printPhaseIds: ['submission'],
      // The voting phase has its own switch, which the submission phase does not read.
      externalBallots: false,
      advance: false,
      maxVotesPerMember: 2,
    });

    const options = await adminCaller.decision.getExternalBallotOptions({
      processInstanceId: instanceId,
    });
    const { snapshot } = await adminCaller.decision.createExternalBallotBatch({
      processInstanceId: instanceId,
      locale: 'en',
      count: 1,
    });

    expect(options.blocker).toBeNull();
    expect(snapshot).toMatchObject({ isRanked: true, rankCount: 2 });
    expect(snapshot.proposals.map(({ title }) => title)).toEqual([
      'Crosswalk lighting',
      'Rec center hours',
      'Tree planting',
    ]);
  });
});
