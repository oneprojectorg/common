import { countBallotProposals } from '../countBallotProposals';
import { resolvePhases } from '../instancePhases';
import { getInstanceCurrentPhase } from '../utils/instance';
import { assertBallotBatchAccess } from './ballotBatchAuth';
import { getBallotCategoryScope, getBallotPrintRules } from './ballotSheet';
import { MAX_BALLOT_SHEETS_PER_BATCH } from './constants';
import type { BallotPrintOptions } from './schemas';

/** What the print dialog offers for a decision, and why it cannot print when it cannot. */
export const getBallotPrintOptions = async ({
  authUserId,
  processInstanceId,
}: {
  authUserId: string;
  processInstanceId: string;
}): Promise<BallotPrintOptions> => {
  const decision = await assertBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  const instance = await resolvePhases({ instance: decision.instance });
  const phase = getInstanceCurrentPhase(instance);

  const [rules, scope, proposalCount] = await Promise.all([
    getBallotPrintRules({ instance }),
    phase
      ? getBallotCategoryScope({ profileId: decision.profileId, phase })
      : { categories: [], isCategoryRequired: false },
    countBallotProposals({ instance }),
  ]);
  const categories = await Promise.all(
    scope.categories.map(async (category) => ({
      ...category,
      proposalCount: await countBallotProposals({
        instance,
        taxonomyTermId: category.id,
      }),
    })),
  );

  return {
    blocker:
      rules.blocker ?? (proposalCount === 0 ? ('no_proposals' as const) : null),
    categories,
    isCategoryRequired: scope.isCategoryRequired,
    nextSheetNumber: decision.instance.nextBallotSheetNumber,
    maxSheetCount: MAX_BALLOT_SHEETS_PER_BATCH,
    logoUrl: decision.logoUrl,
    decisionUrl: decision.decisionUrl,
  };
};
