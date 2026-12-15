import fc from 'fast-check';

import type { SmsVotingRules } from '../helpers/smsVotingDecision';

// The trimmed-length floor of createInstanceSchema's name.
const DECISION_NAME_MIN_LENGTH = 3;

// A filter, but it rejects only the few graphemes that are whitespace.
const visibleGraphemeArbitrary = fc
  .string({ unit: 'grapheme', minLength: 1, maxLength: 1 })
  .filter((grapheme) => grapheme.trim() === grapheme);

const wordArbitrary = (minLength: number) =>
  fc.string({
    unit: visibleGraphemeArbitrary,
    minLength,
    maxLength: Math.max(minLength, 10),
  });

// Text a person types: any script and emoji, single spaces between words,
// and nothing to trim.
export const userTextArbitrary = ({
  minLength = 1,
}: { minLength?: number } = {}): fc.Arbitrary<string> =>
  fc
    .tuple(
      wordArbitrary(minLength),
      fc.array(wordArbitrary(1), { maxLength: 3 }),
    )
    .map(([first, rest]) => [first, ...rest].join(' '));

// Every combination of the two rules: a budget, a pick limit, both or neither.
export const votingRulesArbitrary: fc.Arbitrary<SmsVotingRules> = fc.record(
  {
    voterBudget: fc.integer({ min: 0, max: 2000 }),
    maxVotesPerMember: fc.integer({ min: 1, max: 5 }),
  },
  { requiredKeys: [] },
);

type DecisionFields = {
  name: string;
  voting: SmsVotingRules;
};

type ProposalFields = {
  title: string;
  cost: number;
};

type DecisionGraphFields = {
  decision: DecisionFields;
  proposal: ProposalFields;
};

type FieldArbitraries<Fields> = {
  [Key in keyof Fields]: fc.Arbitrary<Fields[Key]>;
};

const DEFAULT_FIELDS: {
  [Entity in keyof DecisionGraphFields]: FieldArbitraries<
    DecisionGraphFields[Entity]
  >;
} = {
  decision: {
    name: userTextArbitrary({ minLength: DECISION_NAME_MIN_LENGTH }),
    voting: votingRulesArbitrary,
  },
  proposal: {
    title: userTextArbitrary(),
    cost: fc.integer({ min: 0, max: 1000 }),
  },
};

const RELATIONS = {
  decision: {},
  proposal: { decision: { arity: '1', type: 'decision' } },
} as const;

export type DecisionGraphOptions = {
  // How many of each entity to generate. A proposal with no decision in the
  // pool brings its own, so asking for proposals alone gives a valid graph.
  pool?: { [Entity in keyof DecisionGraphFields]?: fc.ArrayConstraints };
  // Replaces the arbitrary of a field, to pin it or to narrow it.
  fields?: {
    [Entity in keyof DecisionGraphFields]?: Partial<
      FieldArbitraries<DecisionGraphFields[Entity]>
    >;
  };
};

export type DecisionGraph = fc.EntityGraphValue<
  DecisionGraphFields,
  typeof RELATIONS
>;

export const decisionGraphArbitrary = ({
  pool = {},
  fields = {},
}: DecisionGraphOptions = {}): fc.Arbitrary<DecisionGraph> => {
  const decision: FieldArbitraries<DecisionFields> = {
    ...DEFAULT_FIELDS.decision,
    ...fields.decision,
  };
  const proposal: FieldArbitraries<ProposalFields> = {
    ...DEFAULT_FIELDS.proposal,
    ...fields.proposal,
  };
  return fc.entityGraph<DecisionGraphFields, typeof RELATIONS>(
    { decision, proposal },
    RELATIONS,
    { initialPoolConstraints: pool, noNullPrototype: true },
  );
};

export type DecisionEntity = DecisionGraph['decision'][number];

export type ProposalEntity = DecisionGraph['proposal'][number];
