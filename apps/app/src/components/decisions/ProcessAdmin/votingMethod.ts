import type { PhaseRules } from '@op/api/encoders';

export const VOTING_METHODS = ['simple', 'knapsack', 'rank'] as const;

export type VotingMethod = (typeof VOTING_METHODS)[number];

type VotingRules = NonNullable<PhaseRules['voting']>;

type MethodRules = Pick<
  VotingRules,
  'maxVotesPerMember' | 'voterBudget' | 'voterCostField' | 'ranked'
>;

export interface VotingSetupErrors {
  votesPerPerson?: 'votesPerPersonInvalid';
  voterBudget?: 'voterBudgetInvalid';
}

const KNAPSACK_COST_FIELD = 'budget';

/**
 * A phase stores no method: a cost field or budget makes it knapsack, a ranked
 * ballot without one stack rank, anything else simple voting. Knapsack writes its
 * cost field on choice, so it reads back as knapsack before a budget is typed.
 */
export function getVotingMethod(rules: PhaseRules): VotingMethod {
  const voting = rules.voting;

  if (
    voting?.voterBudget !== undefined ||
    voting?.voterCostField !== undefined
  ) {
    return 'knapsack';
  }

  return voting?.ranked === true ? 'rank' : 'simple';
}

/** The rules patch for choosing `method`; choosing the saved method brings back its saved settings. */
export function getVotingMethodPatch({
  method,
  savedRules,
}: {
  method: VotingMethod;
  savedRules: PhaseRules;
}): PhaseRules {
  if (method === getVotingMethod(savedRules)) {
    const saved = savedRules.voting;

    return {
      voting: {
        maxVotesPerMember: saved?.maxVotesPerMember,
        voterBudget: saved?.voterBudget,
        voterCostField: saved?.voterCostField,
        ranked: saved?.ranked,
      },
    };
  }

  const cleared: MethodRules = {
    maxVotesPerMember: undefined,
    voterBudget: undefined,
    voterCostField: undefined,
    ranked: undefined,
  };

  switch (method) {
    case 'simple':
      return {
        voting: {
          ...cleared,
          maxVotesPerMember: savedRules.voting?.maxVotesPerMember,
        },
      };
    case 'knapsack':
      return { voting: { ...cleared, voterCostField: KNAPSACK_COST_FIELD } };
    case 'rank':
      return {
        voting: {
          ...cleared,
          maxVotesPerMember: savedRules.voting?.maxVotesPerMember,
          ranked: true,
        },
      };
  }
}

export function getVotingSetupErrors(rules: PhaseRules): VotingSetupErrors {
  const voting = rules.voting;

  if (getVotingMethod(rules) === 'knapsack') {
    const budget = voting?.voterBudget;

    return budget !== undefined && Number.isFinite(budget) && budget > 0
      ? {}
      : { voterBudget: 'voterBudgetInvalid' };
  }

  const votes = voting?.maxVotesPerMember;

  return votes === undefined || (Number.isInteger(votes) && votes > 0)
    ? {}
    : { votesPerPerson: 'votesPerPersonInvalid' };
}

export function hasVotingSetupErrors(rules: PhaseRules): boolean {
  return Object.keys(getVotingSetupErrors(rules)).length > 0;
}
