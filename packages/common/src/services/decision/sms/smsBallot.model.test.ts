import { TestDecisionsDataManager } from '@op/common/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  type SmsVotingRules,
  seedSmsVotingDecision,
} from '../../../../testing/helpers/smsVotingDecision';
import {
  type SmsBallotSummary,
  addSmsBallotPicks,
  deleteBallotDraft,
  moveSmsBallotPick,
  removeSmsBallotPick,
  summarizeSmsBallot,
} from './smsBallot';

type BallotModel = { picks: number[] };

type BallotKey = { authUserId: string; instanceId: string };

type BallotRules = {
  costByCode: ReadonlyMap<number, number>;
  budget: number | null;
  maxPicks: number | null;
};

type BallotCommand = fc.AsyncCommand<BallotModel, BallotKey>;

const UNKNOWN_CODE = 999_999;

// Every command reads and writes the test database, so each run costs far
// more than a unit property. Twenty-five runs of up to ten commands keep the
// file inside the integration time budget.
const DATABASE_RUNS = 25;

// The first three proposals cost 750, so they overrun a 700 budget.
const BUDGETS = [100, 250, 400, 600, 50];

describe('smsBallot model', () => {
  it.for<{ name: string; voting: SmsVotingRules }>([
    // One rule per case: the four cheapest proposals cost 800, so under a
    // 700 budget a fourth pick never reaches a limit of three.
    { name: 'a budget', voting: { voterBudget: 700 } },
    { name: 'a pick limit', voting: { maxVotesPerMember: 3 } },
    { name: 'no budget and no pick limit', voting: {} },
    // Both rules: 400 and 600 fill a 1000 budget in two picks, and 100, 250
    // and 400 fill three picks, after which a 600 pick breaks both rules.
    {
      name: 'a budget and a pick limit',
      voting: { voterBudget: 1000, maxVotesPerMember: 3 },
    },
  ])(
    'keeps the stored ballot equal to the model under $name',
    { timeout: 120_000 },
    async ({ voting }, { task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { key, codes } = await seedSmsVotingDecision(
        testData,
        voting,
        BUDGETS,
      );
      const rules: BallotRules = {
        costByCode: new Map(
          codes.map((code, index) => [code, BUDGETS[index] ?? 0]),
        ),
        budget: voting.voterBudget ?? null,
        maxPicks: voting.maxVotesPerMember ?? null,
      };

      await fc.assert(
        fc.asyncProperty(
          fc.commands(ballotCommandArbitraries({ codes, rules }), {
            maxCommands: 10,
          }),
          async (commands) => {
            await fc.asyncModelRun(async () => {
              await deleteBallotDraft(key);
              return { model: { picks: [] }, real: key };
            }, commands);
          },
        ),
        {
          numRuns: DATABASE_RUNS,
          // Random commands seldom fill three picks and then overrun the
          // budget with a fourth, so this sequence always tries it.
          examples: [
            [
              [
                new AddCommand(codes.slice(0, 3), rules),
                new AddCommand(codes.slice(3, 4), rules),
              ],
            ],
          ],
        },
      );
    },
  );
});

const ballotCommandArbitraries = ({
  codes,
  rules,
}: {
  codes: number[];
  rules: BallotRules;
}): fc.Arbitrary<BallotCommand>[] => {
  // Mostly the same four codes, so later commands find them on the ballot
  // and a fourth pick can pass a limit of three.
  const codeArbitrary = fc.oneof(
    { arbitrary: fc.constantFrom(...codes.slice(0, 4)), weight: 3 },
    { arbitrary: fc.constantFrom(...codes, UNKNOWN_CODE), weight: 1 },
  );
  // The clamp edges: below the first position, the first, and past the end.
  const positionArbitrary = fc.oneof(
    fc.constantFrom(-1, 0, 1, 99),
    fc.integer({ min: 1, max: 5 }),
  );
  return [
    fc
      .array(codeArbitrary, { maxLength: 3 })
      .map((picked) => new AddCommand(picked, rules)),
    codeArbitrary.map((code) => new RemoveCommand(code, rules)),
    fc
      .record({
        code: codeArbitrary,
        position: positionArbitrary,
      })
      .map(({ code, position }) => new MoveCommand(code, position, rules)),
    fc.constant(new SummaryCommand(rules)),
  ];
};

class AddCommand implements BallotCommand {
  constructor(
    readonly codes: number[],
    readonly rules: BallotRules,
  ) {}

  check = () => true;

  async run(model: BallotModel, key: BallotKey) {
    const hadPicks = model.picks.length > 0;
    const expected = this.codes.map((code) =>
      applyAdd(model, code, this.rules),
    );

    const added = await addSmsBallotPicks({ ...key, codes: this.codes });

    expect(added.hadPicks).toBe(hadPicks);
    expect(added.results.map(describeResult)).toEqual(expected);
    expectSummary(added.summary, model, this.rules);
  }

  toString = () => `add(${this.codes.join(',')})`;
}

class RemoveCommand implements BallotCommand {
  constructor(
    readonly code: number,
    readonly rules: BallotRules,
  ) {}

  check = () => true;

  async run(model: BallotModel, key: BallotKey) {
    const index = model.picks.indexOf(this.code);
    if (index !== -1) {
      model.picks.splice(index, 1);
    }

    const { change, summary } = await removeSmsBallotPick({
      ...key,
      code: this.code,
    });

    expect(change).toMatchObject(
      index === -1
        ? { status: 'not_on_ballot', code: this.code }
        : { status: 'removed', position: index + 1 },
    );
    expectSummary(summary, model, this.rules);
  }

  toString = () => `remove(${this.code})`;
}

class MoveCommand implements BallotCommand {
  constructor(
    readonly code: number,
    readonly position: number,
    readonly rules: BallotRules,
  ) {}

  check = () => true;

  async run(model: BallotModel, key: BallotKey) {
    const index = model.picks.indexOf(this.code);
    const target = Math.min(Math.max(this.position, 1), model.picks.length) - 1;
    if (index !== -1) {
      model.picks.splice(index, 1);
      model.picks.splice(target, 0, this.code);
    }

    const { change, summary } = await moveSmsBallotPick({
      ...key,
      code: this.code,
      position: this.position,
    });

    expect(change).toMatchObject(
      index === -1
        ? { status: 'not_on_ballot', code: this.code }
        : { status: 'moved', position: target + 1 },
    );
    expectSummary(summary, model, this.rules);
  }

  toString = () => `move(${this.code} to ${this.position})`;
}

class SummaryCommand implements BallotCommand {
  constructor(readonly rules: BallotRules) {}

  check = () => true;

  async run(model: BallotModel, key: BallotKey) {
    expectSummary(await summarizeSmsBallot(key), model, this.rules);
  }

  toString = () => 'summary';
}

const applyAdd = (
  model: BallotModel,
  code: number,
  { costByCode, budget, maxPicks }: BallotRules,
): string => {
  const cost = costByCode.get(code);
  if (cost === undefined) {
    return `unknown ${code}`;
  }
  const existing = model.picks.indexOf(code);
  if (existing !== -1) {
    return `duplicate ${code} at ${existing + 1}`;
  }
  if (maxPicks !== null && model.picks.length >= maxPicks) {
    return `limit_reached ${code} limit ${maxPicks}`;
  }
  const allocated = allocatedFor(model, costByCode);
  if (budget !== null && allocated + cost > budget) {
    return `over_budget ${code} remaining ${budget - allocated}`;
  }
  model.picks.push(code);
  return `added ${code} at ${model.picks.length}`;
};

const describeResult = (
  result: Awaited<ReturnType<typeof addSmsBallotPicks>>['results'][number],
): string => {
  switch (result.status) {
    case 'unknown':
      return `unknown ${result.code}`;
    case 'duplicate':
    case 'added':
      return `${result.status} ${result.pick.code} at ${result.position}`;
    case 'limit_reached':
      return `limit_reached ${result.pick.code} limit ${result.limit}`;
    case 'over_budget':
      return `over_budget ${result.pick.code} remaining ${result.remaining}`;
  }
};

const expectSummary = (
  summary: SmsBallotSummary,
  model: BallotModel,
  { costByCode, budget, maxPicks }: BallotRules,
) => {
  const allocated = allocatedFor(model, costByCode);

  expect(summary.picks.map((pick) => pick.code)).toEqual(model.picks);
  expect(summary.picks.map((pick) => pick.cost)).toEqual(
    model.picks.map((code) => costByCode.get(code)),
  );
  expect(summary).toMatchObject({
    allocated,
    budget,
    maxPicks,
    remaining: budget === null ? null : budget - allocated,
  });
  if (budget !== null) {
    expect(allocated).toBeLessThanOrEqual(budget);
  }
  if (maxPicks !== null) {
    expect(summary.picks.length).toBeLessThanOrEqual(maxPicks);
  }
};

const allocatedFor = (
  model: BallotModel,
  costByCode: ReadonlyMap<number, number>,
) =>
  model.picks.reduce((total, code) => total + (costByCode.get(code) ?? 0), 0);
