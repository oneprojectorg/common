import { countBallotProposals } from '../countBallotProposals';
import { countBallotProposalsByCategory } from '../countBallotProposalsByCategory';
import type { PhaseScopedInstance } from '../getProposalsForPhase';
import { resolvePhases } from '../instancePhases';
import type { PhaseInstanceData } from '../schemas/instanceData';
import { getInstanceCurrentPhase } from '../utils/instance';
import { MAX_EXTERNAL_BALLOTS_PER_BATCH } from './constants';
import {
  getBallotCategoryScope,
  getExternalBallotRules,
} from './externalBallot';
import { assertExternalBallotBatchAccess } from './externalBallotBatchAuth';
import { getExternalBallotLogoUrl } from './getExternalBallotLogoUrl';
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

  const [rules, scope, proposalCount, nextBallotNumber, logoUrl] =
    await Promise.all([
      getExternalBallotRules({ instance }),
      getCategoryScope({
        instance,
        phase: getInstanceCurrentPhase(instance),
        profileId: decision.profileId,
      }),
      countBallotProposals({ instance }),
      getNextExternalBallotNumber({ processInstanceId }),
      getExternalBallotLogoUrl(decision.instance.ownerProfileId),
    ]);

  return {
    blocker: rules.blocker ?? (proposalCount === 0 ? 'no_proposals' : null),
    ...scope,
    nextBallotNumber,
    maxBallotCount: MAX_EXTERNAL_BALLOTS_PER_BATCH,
    logoUrl,
    decisionUrl: decision.decisionUrl,
  };
};

/** The categories of the phase, each with the proposals on its ballot. */
async function getCategoryScope({
  instance,
  phase,
  profileId,
}: {
  instance: PhaseScopedInstance;
  phase: PhaseInstanceData | null;
  profileId: string;
}): Promise<Pick<ExternalBallotOptions, 'categories' | 'isCategoryRequired'>> {
  const { categories, isCategoryRequired } = await getBallotCategoryScope({
    profileId,
    phase,
  });
  const proposalCounts = await countBallotProposalsByCategory({
    instance,
    taxonomyTermIds: categories.map((category) => category.id),
  });

  return {
    isCategoryRequired,
    categories: categories.map((category) => ({
      ...category,
      proposalCount: proposalCounts.get(category.id) ?? 0,
    })),
  };
}
