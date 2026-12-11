import { describe, expect, it } from 'vitest';

import {
  getVotingMethod,
  getVotingMethodPatch,
  getVotingSetupErrors,
  withoutMethodRules,
  isChargedFromBudgetField,
} from './votingMethod';

describe('getVotingMethod', () => {
  it('reads a budget or a cost field as knapsack, ranked or not', () => {
    expect(getVotingMethod({ voting: { voterBudget: 10 } })).toBe('knapsack');
    expect(getVotingMethod({ voting: { voterCostField: 'budget' } })).toBe(
      'knapsack',
    );
    expect(getVotingMethod({ voting: { voterBudget: 10, ranked: true } })).toBe(
      'knapsack',
    );
  });

  it('reads a ranked ballot with no budget as stack rank', () => {
    expect(getVotingMethod({ voting: { ranked: true } })).toBe('rank');
  });

  it('reads everything else as simple voting', () => {
    expect(getVotingMethod({})).toBe('simple');
    expect(getVotingMethod({ voting: { maxVotesPerMember: 3 } })).toBe(
      'simple',
    );
  });
});

describe('getVotingMethodPatch', () => {
  it('clears the other method and charges knapsack from the budget field', () => {
    expect(
      getVotingMethodPatch({
        method: 'knapsack',
        savedRules: { voting: { submit: true, maxVotesPerMember: 3 } },
      }),
    ).toEqual({
      voting: {
        maxVotesPerMember: undefined,
        voterBudget: undefined,
        voterCostField: 'budget',
        ranked: undefined,
      },
    });
  });

  it('ranks the ballot for stack rank and keeps the saved votes per person', () => {
    expect(
      getVotingMethodPatch({
        method: 'rank',
        savedRules: {
          voting: { voterBudget: 500, voterCostField: 'cost' },
        },
      }),
    ).toEqual({
      voting: {
        maxVotesPerMember: undefined,
        voterBudget: undefined,
        voterCostField: undefined,
        ranked: true,
      },
    });
    expect(
      getVotingMethodPatch({
        method: 'rank',
        savedRules: { voting: { submit: true, maxVotesPerMember: 3 } },
      }).voting,
    ).toMatchObject({ maxVotesPerMember: 3, ranked: true });
  });

  it('stops ranking the ballot when simple voting replaces stack rank', () => {
    expect(
      getVotingMethodPatch({
        method: 'simple',
        savedRules: { voting: { maxVotesPerMember: 3, ranked: true } },
      }),
    ).toEqual({
      voting: {
        maxVotesPerMember: 3,
        voterBudget: undefined,
        voterCostField: undefined,
        ranked: undefined,
      },
    });
  });

  it('brings back every saved setting when the saved method is picked again', () => {
    expect(
      getVotingMethodPatch({
        method: 'knapsack',
        savedRules: {
          voting: { voterBudget: 500, voterCostField: 'cost', ranked: true },
        },
      }),
    ).toEqual({
      voting: {
        maxVotesPerMember: undefined,
        voterBudget: 500,
        voterCostField: 'cost',
        ranked: true,
      },
    });
  });
});

describe('getVotingSetupErrors', () => {
  it('takes a blank or whole positive vote count', () => {
    expect(getVotingSetupErrors({})).toEqual({});
    expect(getVotingSetupErrors({ voting: { maxVotesPerMember: 4 } })).toEqual(
      {},
    );
  });

  it('refuses a vote count below 1 or with a fraction', () => {
    for (const maxVotesPerMember of [0, -1, 2.5]) {
      expect(getVotingSetupErrors({ voting: { maxVotesPerMember } })).toEqual({
        votesPerPerson: 'votesPerPersonInvalid',
      });
    }
  });

  it('asks knapsack for a budget above 0', () => {
    expect(
      getVotingSetupErrors({ voting: { voterCostField: 'budget' } }),
    ).toEqual({ voterBudget: 'voterBudgetInvalid' });
    expect(getVotingSetupErrors({ voting: { voterBudget: 0 } })).toEqual({
      voterBudget: 'voterBudgetInvalid',
    });
    expect(getVotingSetupErrors({ voting: { voterBudget: 0.5 } })).toEqual({});
  });
});

describe('withoutMethodRules', () => {
  it('drops the method settings and keeps the other voting rules', () => {
    expect(
      withoutMethodRules({
        submit: true,
        maxVotesPerMember: 3,
        voterBudget: undefined,
        ranked: true,
      }),
    ).toEqual({ submit: true });
  });

  it('returns the same rules when there is nothing to drop', () => {
    const voting = { submit: true };
    expect(withoutMethodRules(voting)).toBe(voting);
  });
});

describe('isChargedFromBudgetField', () => {
  it('is true for knapsack spending from the budget field', () => {
    expect(isChargedFromBudgetField({ voting: { voterBudget: 500 } })).toBe(
      true,
    );
    expect(
      isChargedFromBudgetField({ voting: { voterCostField: 'budget' } }),
    ).toBe(true);
  });

  it('is false for another cost field or another method', () => {
    expect(
      isChargedFromBudgetField({
        voting: { voterBudget: 10, voterCostField: 'dots' },
      }),
    ).toBe(false);
    expect(isChargedFromBudgetField({ voting: { maxVotesPerMember: 3 } })).toBe(
      false,
    );
    expect(isChargedFromBudgetField({})).toBe(false);
  });
});
