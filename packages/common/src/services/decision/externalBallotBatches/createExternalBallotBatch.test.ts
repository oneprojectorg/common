import { mockCollab } from '@op/collab/testing';
import {
  TestDecisionsDataManager,
  schemaWithRankedBudgetPipeline,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { getIndividualProfileId } from '../../access';
import { resolvePhases } from '../instancePhases';
import { parseProposalData } from '../proposalDataSchema';
import { writeExternalBallotBatch } from './createExternalBallotBatch';
import { getExternalBallot } from './externalBallot';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';

const ballotSchema = {
  ...schemaWithRankedBudgetPipeline,
  id: 'external-ballot-write',
  phases: schemaWithRankedBudgetPipeline.phases.map((phase) =>
    phase.id === 'voting'
      ? {
          ...phase,
          rules: {
            ...phase.rules,
            voting: { ...phase.rules.voting, externalBallots: true },
          },
        }
      : phase,
  ),
};

const readInstance = (instanceId: string) =>
  db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: {},
    with: {
      externalBallotBatches: {
        columns: { firstBallotNumber: true, lastBallotNumber: true },
      },
    },
  });

// The builder gives no ballot that the API cannot return, so the test changes
// a built ballot and passes it to the write.
describe('writeExternalBallotBatch', () => {
  it('writes no batch and takes no ballot number when the ballot holds a value the API cannot return', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: ballotSchema,
    });
    const instanceId = setup.instance.instance.id;
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Tree planting' },
      status: ProposalStatus.SUBMITTED,
    });
    const { collaborationDocId } = parseProposalData(proposal.proposalData);
    if (!collaborationDocId) {
      throw new Error('The proposal has no collaboration document');
    }
    mockCollab.setDocFragments(collaborationDocId, { title: 'Tree planting' });
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    const decision = await assertExternalBallotBatchAccess({
      authUserId: setup.user.id,
      processInstanceId: instanceId,
    });
    const ballot = await getExternalBallot({
      instance: await resolvePhases({ instance: decision.instance }),
      profileId: decision.profileId,
      decisionName: decision.decisionName,
    });
    const batch = {
      processInstanceId: instanceId,
      locale: 'en' as const,
      count: 10,
      issuedByProfileId: await getIndividualProfileId(setup.user.id),
    };

    await expect(
      writeExternalBallotBatch({
        ...batch,
        ballot: {
          ...ballot,
          snapshot: {
            ...ballot.snapshot,
            rankPoints: [Number.POSITIVE_INFINITY],
          },
        },
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });

    expect(await readInstance(instanceId)).toEqual({
      externalBallotBatches: [],
    });

    // The ballot as built is written, so the refusal above is the check.
    await writeExternalBallotBatch({ ...batch, ballot });

    expect(await readInstance(instanceId)).toEqual({
      externalBallotBatches: [{ firstBallotNumber: 1, lastBallotNumber: 10 }],
    });
  });
});
