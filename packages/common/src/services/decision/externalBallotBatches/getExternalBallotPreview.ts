import type { ExternalBallotBatchSnapshot } from '@op/db/schema';

import { resolvePhases } from '../instancePhases';
import { getExternalBallot } from './externalBallot';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';

/** What a ballot issued now would show. Takes no ballot number and stores nothing. */
export const getExternalBallotPreview = async ({
  authUserId,
  processInstanceId,
  taxonomyTermId,
}: {
  authUserId: string;
  processInstanceId: string;
  taxonomyTermId?: string;
}): Promise<ExternalBallotBatchSnapshot> => {
  const decision = await assertExternalBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  const { snapshot } = await getExternalBallot({
    instance: await resolvePhases({ instance: decision.instance }),
    profileId: decision.profileId,
    decisionName: decision.decisionName,
    taxonomyTermId,
  });

  return snapshot;
};
