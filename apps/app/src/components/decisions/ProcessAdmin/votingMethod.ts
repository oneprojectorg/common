import type { PhaseRules } from '@op/api/encoders';
import {
  getVoterBudget,
  getVoterCostField,
  isRankedVoting,
} from '@op/common/client';

import { BUDGET_FIELD_KEY } from '../proposalTemplate';

export const VOTING_METHODS = ['simple', 'knapsack', 'rank'] as const;

export type VotingMethod = (typeof VOTING_METHODS)[number];

type VotingRules = NonNullable<PhaseRules['voting']>;

type MethodRules = Pick<
  VotingRules,
  'maxVotesPerMember' | 'voterBudget' | 'voterCostField' | 'ranked'
>;

const CLEARED_METHOD_RULES: MethodRules = {
  maxVotesPerMember: undefined,
  voterBudget: undefined,
  voterCostField: undefined,
  ranked: undefined,
};

export interface VotingSetupErrors {
  votesPerPerson?: 'votesPerPersonInvalid';
  voterBudget?: 'voterBudgetInvalid';
}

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

  return isRankedVoting({ rules }) ? 'rank' : 'simple';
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
    return { voting: getMethodRules(savedRules.voting) };
  }

  return method === 'knapsack'
    ? { voting: { ...CLEARED_METHOD_RULES, voterCostField: BUDGET_FIELD_KEY } }
    : {
        voting: {
          ...CLEARED_METHOD_RULES,
          maxVotesPerMember: savedRules.voting?.maxVotesPerMember,
        },
      };
}

/** The voting rules without the method's own: what may still change while voting is under way. */
export function withoutMethodRules(voting: VotingRules): VotingRules {
  if (!Object.keys(CLEARED_METHOD_RULES).some((key) => key in voting)) {
    return voting;
  }
  const { maxVotesPerMember, voterBudget, voterCostField, ranked, ...rest } =
    voting;
  return rest;
}

/** Whether knapsack voting under these rules spends from the proposal form's budget field. */
export function isChargedFromBudgetField(rules: PhaseRules): boolean {
  return (
    getVotingMethod(rules) === 'knapsack' &&
    getVoterCostField({ rules }) === BUDGET_FIELD_KEY
  );
}

export function getVotingSetupErrors(rules: PhaseRules): VotingSetupErrors {
  if (getVotingMethod(rules) === 'knapsack') {
    return getVoterBudget({ rules }) === undefined
      ? { voterBudget: 'voterBudgetInvalid' }
      : {};
  }

  const votes = rules.voting?.maxVotesPerMember;

  return votes === undefined || (Number.isInteger(votes) && votes > 0)
    ? {}
    : { votesPerPerson: 'votesPerPersonInvalid' };
}

export function hasVotingSetupErrors(rules: PhaseRules): boolean {
  return Object.keys(getVotingSetupErrors(rules)).length > 0;
}

function getMethodRules(voting: VotingRules | undefined): MethodRules {
  return {
    maxVotesPerMember: voting?.maxVotesPerMember,
    voterBudget: voting?.voterBudget,
    voterCostField: voting?.voterCostField,
    ranked: voting?.ranked,
  };
}
