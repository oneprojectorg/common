import { countBallotProposals } from '../countBallotProposals';
import { countBallotProposalsByCategory } from '../countBallotProposalsByCategory';
import { resolvePhases } from '../instancePhases';
import { getInstanceCurrentPhase } from '../utils/instance';
import { MAX_EXTERNAL_BALLOTS_PER_BATCH } from './constants';
import {
  getBallotCategoryScope,
  getExternalBallotRules,
} from './externalBallot';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';
import { getNextExternalBallotNumber } from './getNextExternalBallotNumber';
import type { ExternalBallotOptions } from './schemas';

/** What a decision offers for an issue of external ballots, and why it cannot issue when it cannot. */
export const getExternalBallotOptions = async ({
  authUserId,
  processInstanceId,
}: {
  authUserId: string;
  processInstanceId: string;
}): Promise<ExternalBallotOptions> => {
  const decision = await assertExternalBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  const instance = await resolvePhases({ instance: decision.instance });
  const phase = getInstanceCurrentPhase(instance);

  const [rules, scope, proposalCount, nextBallotNumber] = await Promise.all([
    getExternalBallotRules({ instance }),
    phase
      ? getBallotCategoryScope({ profileId: decision.profileId, phase })
      : { categories: [], isCategoryRequired: false },
    countBallotProposals({ instance }),
    getNextExternalBallotNumber({ processInstanceId }),
  ]);
  const proposalCounts = await countBallotProposalsByCategory({
    instance,
    taxonomyTermIds: scope.categories.map((category) => category.id),
  });
  const categories = scope.categories.map((category) => ({
    ...category,
    proposalCount: proposalCounts.get(category.id) ?? 0,
  }));

  return {
    blocker:
      rules.blocker ?? (proposalCount === 0 ? ('no_proposals' as const) : null),
    categories,
    isCategoryRequired: scope.isCategoryRequired,
    nextBallotNumber,
    maxBallotCount: MAX_EXTERNAL_BALLOTS_PER_BATCH,
    logoUrl: decision.logoUrl,
    decisionUrl: decision.decisionUrl,
  };
};
