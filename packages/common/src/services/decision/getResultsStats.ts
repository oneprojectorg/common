import { cache } from '@op/cache';
import { and, db, desc, eq } from '@op/db/client';
import {
  decisionProcessResultSelections,
  decisionProcessResults,
  processInstances,
  proposals,
} from '@op/db/schema';
import { permission } from 'access-zones';

import type { MoneyAmount } from '../../money';
import { NotFoundError } from '../../utils';
import type { AccessUser } from '../access';
import { assertDecisionViewAccess } from './assertDecisionViewAccess';
import { normalizeBudget } from './proposalDataSchema';
import { readProposalTemplate } from './readProposalTemplate';
import { getTemplateBudgetCurrency } from './templateBudget';

type ResultsStats = {
  membersVoted: number;
  proposalsFunded: number;
  /** Null when the awards are in more than one currency: no sum is honest. */
  totalAllocated: MoneyAmount | null;
};

export const getResultsStats = async ({
  instanceId,
  user,
}: {
  instanceId: string;
  user?: AccessUser;
}): Promise<ResultsStats | null> => {
  const instance = await db
    .select({
      instanceId: processInstances.id,
      profileId: processInstances.profileId,
      ownerProfileId: processInstances.ownerProfileId,
      instanceData: processInstances.instanceData,
      status: processInstances.status,
    })
    .from(processInstances)
    .where(eq(processInstances.id, instanceId))
    .limit(1);

  if (!instance[0]) {
    throw new NotFoundError('Process instance', instanceId);
  }

  if (!instance[0].profileId) {
    throw new NotFoundError('Decision profile', instanceId);
  }

  await assertDecisionViewAccess({
    user,
    instance: instance[0],
    orgFallbackPermissions: [{ decisions: permission.READ }],
  });

  const processCurrency = getTemplateBudgetCurrency(
    readProposalTemplate(instance[0].instanceData),
  );

  // The cache key is the instance id alone, so the access assert must run
  // before the cache is read.
  return cache({
    type: 'decision',
    params: [instanceId, 'stats:v2'],
    fetch: () => computeResultsStats({ instanceId, processCurrency }),
  });
};

const computeResultsStats = async ({
  instanceId,
  processCurrency,
}: {
  instanceId: string;
  processCurrency: string;
}): Promise<ResultsStats | null> => {
  // Failed and reverted runs stay as audit records; they are not the current
  // results, so they resolve to "no results" rather than an error.
  const result = await db._query.decisionProcessResults.findFirst({
    where: and(
      eq(decisionProcessResults.processInstanceId, instanceId),
      eq(decisionProcessResults.success, true),
    ),
    orderBy: [desc(decisionProcessResults.executedAt)],
  });

  if (!result) {
    return null;
  }

  const membersVoted = result.voterCount;

  const selectedProposalsWithData = await db
    .select({
      proposalId: decisionProcessResultSelections.proposalId,
      proposalData: proposals.proposalData,
      allocated: decisionProcessResultSelections.allocated,
    })
    .from(decisionProcessResultSelections)
    .innerJoin(
      proposals,
      eq(decisionProcessResultSelections.proposalId, proposals.id),
    )
    .where(eq(decisionProcessResultSelections.processResultId, result.id));

  const proposalsFunded = selectedProposalsWithData.length;

  // If no proposals were selected, return zeros for funded stats
  if (proposalsFunded === 0) {
    return {
      membersVoted,
      proposalsFunded: 0,
      totalAllocated: { amount: 0, currency: processCurrency },
    };
  }

  const amounts = selectedProposalsWithData.flatMap((item) => {
    const proposalData = item.proposalData as Record<string, unknown>;
    const amount = getSelectionAmount({
      allocated: item.allocated,
      budget: normalizeBudget(proposalData?.budget),
      processCurrency,
    });
    return amount ? [amount] : [];
  });

  return {
    membersVoted,
    proposalsFunded,
    totalAllocated: sumInOneCurrency(amounts, processCurrency),
  };
};

/**
 * What a selection was funded with, priced as the result cards price it: the
 * award in the proposal's budget currency, else the process's; or, with no
 * award, the budget the proposal asked for.
 */
function getSelectionAmount({
  allocated,
  budget,
  processCurrency,
}: {
  allocated: string | null;
  budget: MoneyAmount | undefined;
  processCurrency: string;
}): MoneyAmount | undefined {
  if (allocated === null) {
    return budget;
  }
  const amount = Number(allocated);
  return Number.isNaN(amount)
    ? undefined
    : { amount, currency: budget?.currency ?? processCurrency };
}

function sumInOneCurrency(
  amounts: MoneyAmount[],
  processCurrency: string,
): MoneyAmount | null {
  const currencies = new Set(amounts.map(({ currency }) => currency));
  if (currencies.size > 1) {
    return null;
  }
  return {
    amount: amounts.reduce((sum, { amount }) => sum + amount, 0),
    currency: [...currencies][0] ?? processCurrency,
  };
}
