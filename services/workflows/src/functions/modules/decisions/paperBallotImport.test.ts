import { InngestTestEngine } from '@inngest/test';
import {
  DECISION_URL,
  FIXTURE_SHEETS,
  type FixtureSheet,
} from '@op/ballot-reader/testing';
import {
  ASSETS_BUCKET,
  countExternalBallotScans,
  createExternalBallotImport,
  getExternalBallotReaderContext,
  getLatestResultWithProposals,
  processResults,
  signExternalBallotUploadUrls,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  decisionExternalBallotBatches,
} from '@op/db/schema';
import { Events, event } from '@op/events';
import { createSBServiceClient } from '@op/supabase/server';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readExternalBallotImport } from './readExternalBallotImport';

/**
 * The whole paper ballot chain on the test database and bucket: a printed
 * batch, a photo uploaded to a signed URL, the import recorded, the reading
 * workflow run, the sheet counted by the admin, and the vote in the results.
 */

const readFixture = (fileName: string) =>
  readFileSync(
    createRequire(import.meta.url).resolve(
      `@op/ballot-reader/fixtures/${fileName}`,
    ),
  );

const storage = () => createSBServiceClient().storage.from(ASSETS_BUCKET);

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * A published decision in a voting phase that takes paper ballots, with one
 * proposal per row of the fixture sheet, and the sheet's batch printed with
 * those proposals in the rows the fixture filled.
 */
async function setupPaperBallotDecision(
  testData: TestDecisionsDataManager,
  sheet: FixtureSheet,
) {
  const { snapshot } = sheet;
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: paperBallotSchema({
      ranked: snapshot.isRanked,
      maxVotesPerMember: snapshot.rankCount,
    }),
  });
  const processInstanceId = setup.instance.instance.id;

  const proposals: { id: string }[] = [];
  // One at a time, so the rows keep the snapshot's order.
  for (const { title } of snapshot.proposals) {
    proposals.push(
      await testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId,
        proposalData: { title },
        status: ProposalStatus.SUBMITTED,
      }),
    );
  }

  const advanced = await testData.advancePhase({
    instanceId: processInstanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
  });
  expect(advanced.conflict).toBeFalsy();

  // The fixture's layout, with the decision's proposals in its rows.
  const [batch] = await db
    .insert(decisionExternalBallotBatches)
    .values({
      processInstanceId,
      phaseId: 'voting',
      locale: sheet.locale,
      firstBallotNumber: sheet.firstNumber,
      lastBallotNumber: sheet.lastNumber,
      snapshot: {
        ...snapshot,
        proposals: snapshot.proposals.map((proposal, row) => ({
          ...proposal,
          id: proposals[row]!.id,
        })),
      },
    })
    .returning();

  const admin = await db.query.users.findFirst({
    where: { authUserId: setup.user.id },
    columns: { profileId: true },
  });

  return {
    authUserId: setup.user.id,
    adminProfileId: admin?.profileId,
    processInstanceId,
    proposalIds: proposals.map((proposal) => proposal.id),
    batch: batch!,
  };
}

type PaperBallotDecision = Awaited<ReturnType<typeof setupPaperBallotDecision>>;

/**
 * Uploads the fixture photo as the browser does, records the import, and runs
 * the reading workflow on the event the import sent. Gives the import's scan.
 */
async function importPhoto(
  { authUserId, processInstanceId }: PaperBallotDecision,
  fixtureFileName: string,
) {
  const importId = randomUUID();
  const bytes = readFixture(fixtureFileName);
  const {
    items: [upload],
  } = await signExternalBallotUploadUrls({
    authUserId,
    processInstanceId,
    importId,
    files: [
      { name: 'ballot.png', contentType: 'image/png', size: bytes.length },
    ],
  });
  const { error } = await storage().uploadToSignedUrl(
    upload!.storagePath,
    upload!.token,
    bytes,
    { contentType: 'image/png' },
  );
  expect(error).toBeNull();

  const send = vi.spyOn(event, 'send').mockResolvedValue({ ids: [] });
  const created = await createExternalBallotImport({
    authUserId,
    processInstanceId,
    importId,
    files: [{ storagePath: upload!.storagePath, contentType: 'image/png' }],
  });
  const sent = {
    name: Events.externalBallotImportCreated.name,
    data: { processInstanceId, importId, scanIds: created.scanIds },
  };
  expect(send).toHaveBeenCalledWith(sent);
  send.mockRestore();

  // The fixtures' QR codes hold a fixed URL, so it stands in for the
  // decision's; the batches come from the database.
  const { error: runError } = await new InngestTestEngine({
    function: readExternalBallotImport,
    events: [sent],
    steps: [
      {
        id: 'load-batches',
        handler: async () => ({
          ...(await getExternalBallotReaderContext({ processInstanceId })),
          decisionUrl: DECISION_URL,
        }),
      },
    ],
  }).execute();
  expect(runError).toBeUndefined();

  const [scanId] = created.scanIds;
  const scan = await db.query.decisionExternalBallotScans.findFirst({
    where: { id: scanId },
  });

  return scan!;
}

/** Ends the voting and gives the votes per proposal the results show. */
async function resultVoteCounts(
  testData: TestDecisionsDataManager,
  { authUserId, processInstanceId }: PaperBallotDecision,
) {
  const advanced = await testData.advancePhase({
    instanceId: processInstanceId,
    fromPhaseId: 'voting',
    toPhaseId: 'results',
  });
  expect(advanced.conflict).toBeFalsy();
  // As `onPhaseAdvanced` does on entering the last phase.
  await processResults({ processInstanceId });

  const results = await getLatestResultWithProposals({
    processInstanceId,
    user: { id: authUserId },
  });

  return new Map(
    (results?.items ?? []).map((item) => [item.id, item.voteCount]),
  );
}

describe('paper ballot import', () => {
  it('reads a photo of a sheet, counts it once as a paper vote, and the results include it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const sheet = FIXTURE_SHEETS.unranked;
    const decision = await setupPaperBallotDecision(testData, sheet);
    const { authUserId, processInstanceId, proposalIds } = decision;

    const scan = await importPhoto(decision, 'unranked.scan150.png');

    expect(scan).toMatchObject({
      status: 'ready',
      ballotNumber: 127,
      batchId: decision.batch.id,
    });

    await expect(
      countExternalBallotScans({
        authUserId,
        processInstanceId,
        scanIds: [scan.id],
      }),
    ).resolves.toEqual({ counted: [scan.id], reviewedCount: 0, refused: [] });

    const counted = await db.query.decisionExternalBallotScans.findFirst({
      where: { id: scan.id },
      with: { voteSubmission: { with: { voteProposals: true } } },
    });
    expect(counted).toMatchObject({ status: 'counted' });
    expect(counted?.voteSubmission).toMatchObject({
      processInstanceId,
      submittedByProfileId: null,
      externalBallotScanId: scan.id,
      castByProfileId: decision.adminProfileId,
      source: 'paper',
      voteData: {
        submissionMetadata: { channel: 'paper', ballotNumber: 127 },
      },
    });
    // The fixture fills rows 1 and 4.
    expect(
      counted?.voteSubmission?.voteProposals
        .map(({ proposalId, rank }) => ({ proposalId, rank }))
        .sort(
          (a, b) =>
            proposalIds.indexOf(a.proposalId) -
            proposalIds.indexOf(b.proposalId),
        ),
    ).toEqual([
      { proposalId: proposalIds[0], rank: null },
      { proposalId: proposalIds[3], rank: null },
    ]);

    // Counting the sheet again counts nothing.
    await expect(
      countExternalBallotScans({
        authUserId,
        processInstanceId,
        scanIds: [scan.id],
      }),
    ).resolves.toEqual({
      counted: [],
      reviewedCount: 0,
      refused: [{ scanId: scan.id, reason: 'already_counted' }],
    });

    // A second photo of the same sheet reads as a copy and is not counted.
    const copy = await importPhoto(decision, 'unranked.rotated.png');

    expect(copy).toMatchObject({ status: 'duplicate', ballotNumber: 127 });
    await expect(
      countExternalBallotScans({
        authUserId,
        processInstanceId,
        scanIds: [copy.id],
      }),
    ).resolves.toEqual({
      counted: [],
      reviewedCount: 0,
      refused: [{ scanId: copy.id, reason: 'duplicate' }],
    });

    const votes = await resultVoteCounts(testData, decision);

    expect(proposalIds.map((id) => votes.get(id))).toEqual([1, 0, 0, 1, 0]);
  });

  it('counts a ranked sheet with each choice at the rank it was marked', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const decision = await setupPaperBallotDecision(
      testData,
      FIXTURE_SHEETS.ranked3,
    );
    const { authUserId, processInstanceId, proposalIds } = decision;

    const scan = await importPhoto(decision, 'ranked-3.scan150.png');

    expect(scan).toMatchObject({ status: 'ready', ballotNumber: 4521 });

    const { counted } = await countExternalBallotScans({
      authUserId,
      processInstanceId,
      scanIds: [scan.id],
    });
    expect(counted).toEqual([scan.id]);

    const submission = await db.query.decisionsVoteSubmissions.findFirst({
      where: { externalBallotScanId: scan.id },
      with: { voteProposals: true },
    });
    // The fixture marks row 3 first, row 1 second and row 6 third.
    expect(
      submission?.voteProposals
        .map(({ proposalId, rank }) => ({ proposalId, rank }))
        .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)),
    ).toEqual([
      { proposalId: proposalIds[2], rank: 1 },
      { proposalId: proposalIds[0], rank: 2 },
      { proposalId: proposalIds[5], rank: 3 },
    ]);
    expect(submission).toMatchObject({
      source: 'paper',
      submittedByProfileId: null,
      castByProfileId: decision.adminProfileId,
    });

    const votes = await resultVoteCounts(testData, decision);

    expect(proposalIds.map((id) => votes.get(id))).toEqual([1, 0, 1, 0, 0, 1]);
  });
});

/** Submission, then a voting phase that takes paper ballots, then results. */
function paperBallotSchema({
  ranked,
  maxVotesPerMember,
}: {
  ranked: boolean;
  maxVotesPerMember: number;
}) {
  return {
    id: 'paper-ballot-import',
    version: '1.0.0',
    name: 'Paper ballot import',
    phases: [
      {
        id: 'submission',
        name: 'Submission',
        rules: {
          proposals: { submit: true },
          voting: { submit: false },
          advancement: { method: 'manual' as const, needsApproval: false },
        },
        // No blocks passes every proposal.
        selectionPipeline: { version: '1.0.0', blocks: [] },
      },
      {
        id: 'voting',
        name: 'Voting',
        rules: {
          proposals: { submit: false },
          voting: {
            submit: true,
            ranked,
            maxVotesPerMember,
            externalBallots: true,
          },
          advancement: { method: 'manual' as const, needsApproval: false },
        },
        selectionPipeline: { version: '1.0.0', blocks: [] },
      },
      {
        id: 'results',
        name: 'Results',
        rules: { proposals: { submit: false }, voting: { submit: false } },
      },
    ],
  };
}
