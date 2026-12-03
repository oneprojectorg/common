import type { BallotBatchSnapshot } from '@op/db/schema';

import { resolvePhases } from '../instancePhases';
import { assertBallotBatchAccess } from './ballotBatchAuth';
import { getBallotSheet } from './ballotSheet';

/** What a sheet printed now would show. Takes no sheet number and stores nothing. */
export const getBallotSheetPreview = async ({
  authUserId,
  processInstanceId,
  taxonomyTermId,
}: {
  authUserId: string;
  processInstanceId: string;
  taxonomyTermId?: string;
}): Promise<BallotBatchSnapshot> => {
  const decision = await assertBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  const { snapshot } = await getBallotSheet({
    instance: await resolvePhases({ instance: decision.instance }),
    profileId: decision.profileId,
    decisionName: decision.decisionName,
    taxonomyTermId,
  });

  return snapshot;
};
