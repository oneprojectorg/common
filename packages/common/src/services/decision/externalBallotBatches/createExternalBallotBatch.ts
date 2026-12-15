import { getIndividualProfileId } from '../../access';
import { resolvePhases } from '../instancePhases';
import { getExternalBallot } from './externalBallot';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';
import { getExternalBallotLogoUrl } from './getExternalBallotLogoUrl';
import type {
  CreateExternalBallotBatchInput,
  CreatedExternalBallotBatch,
} from './schemas';
import { writeExternalBallotBatch } from './writeExternalBallotBatch';

/**
 * Records one issue of `count` ballots and gives them the numbers after the
 * decision's last batch. The result is the only copy of the ballots handed out:
 * no operation returns them again.
 */
export const createExternalBallotBatch = async ({
  authUserId,
  processInstanceId,
  taxonomyTermId,
  locale,
  count,
}: CreateExternalBallotBatchInput & {
  authUserId: string;
}): Promise<CreatedExternalBallotBatch> => {
  const decision = await assertExternalBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  const [issuedByProfileId, logoUrl, ballot] = await Promise.all([
    getIndividualProfileId(authUserId),
    getExternalBallotLogoUrl(decision.instance.ownerProfileId),
    getExternalBallot({
      instance: await resolvePhases({ instance: decision.instance }),
      profileId: decision.profileId,
      taxonomyTermId,
    }),
  ]);
  const { snapshot, ...batch } = await writeExternalBallotBatch({
    processInstanceId,
    taxonomyTermId,
    locale,
    count,
    issuedByProfileId,
    ballot,
  });

  return {
    batch: {
      id: batch.id,
      processInstanceId: batch.processInstanceId,
      firstBallotNumber: batch.firstBallotNumber,
      lastBallotNumber: batch.lastBallotNumber,
      categoryName: snapshot.categoryName,
      locale: batch.locale,
      createdAt: batch.createdAt,
      issuedByProfileId: batch.issuedByProfileId,
    },
    snapshot,
    logoUrl,
    decisionUrl: decision.decisionUrl,
  };
};
