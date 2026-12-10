import fc from 'fast-check';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';

import {
  fieldKeyArbitrary,
  fieldPathArbitrary,
  mappingScenarioArbitrary,
  schemaMappingArbitrary,
  setAtPath,
  sourceDataArbitrary,
  unmappedSchemaRef,
} from '../../testing/arbitraries';
import { mapToSchema } from './mapToSchema';
import { schemaMappingSchema } from './schema';
import type {
  FieldMapping,
  MappingInput,
  SchemaMapping,
  SchemaRef,
} from './schema';

const proposalRef: SchemaRef = { type: 'proposal', phaseId: 'submission' };
const reviewRef: SchemaRef = { type: 'review', phaseId: 'feasibility' };
const targetRef: SchemaRef = { type: 'proposal', phaseId: 'ballot' };

const mapProposals = ({
  fields,
  inputs,
  to = targetRef,
}: {
  fields: FieldMapping[];
  inputs: MappingInput[];
  to?: SchemaRef;
}) =>
  mapToSchema({
    mappings: [{ from: proposalRef, to, fields }],
    inputs,
    targetSchema: targetRef,
  });

const proposal = (data: unknown): MappingInput => ({
  schema: proposalRef,
  data,
});

const review = (data: unknown): MappingInput => ({
  schema: reviewRef,
  data,
});

describe('mapToSchema', () => {
  it('copies a field', () => {
    const result = mapProposals({
      fields: [
        { from: 'location', to: 'place' },
        { from: 'cost.amount', to: 'budget' },
      ],
      inputs: [
        proposal({ location: { lat: 1, lng: 2 }, cost: { amount: 50 } }),
      ],
    });

    expect(result.data).toEqual({ place: { lat: 1, lng: 2 }, budget: 50 });
  });

  it('skips an empty source field', () => {
    const result = mapProposals({
      fields: [
        { from: 'title', to: 'title' },
        { from: 'summary', to: 'summary' },
        { from: 'missing', to: 'missing' },
      ],
      inputs: [proposal({ title: '', summary: null })],
    });

    expect(result).toEqual({ data: {} });
  });

  it('fills the field when one input is empty and another has a value', () => {
    const result = mapProposals({
      fields: [{ from: 'title', to: 'title' }],
      inputs: [proposal({ title: '' }), proposal({ title: 'Trees' })],
    });

    expect(result.data).toEqual({ title: 'Trees' });
  });

  it('does not read an inherited property', () => {
    const result = mapProposals({
      fields: [{ from: 'toString', to: 'title' }],
      inputs: [proposal({ title: 'Trees' })],
    });

    expect(result).toEqual({ data: {} });
  });

  it('fills the field when all inputs give equal values', () => {
    const result = mapProposals({
      fields: [{ from: 'title', to: 'title' }],
      inputs: [proposal({ title: 'Trees' }), proposal({ title: 'Trees' })],
    });

    expect(result.data).toEqual({ title: 'Trees' });
  });

  it('leaves the field empty when inputs give different values', () => {
    const result = mapProposals({
      fields: [{ from: 'title', to: 'title' }],
      inputs: [proposal({ title: 'Trees' }), proposal({ title: 'Benches' })],
    });

    expect(result).toEqual({ data: {} });
  });

  it('skips inputs of another source schema', () => {
    const result = mapProposals({
      fields: [{ from: 'title', to: 'title' }],
      inputs: [{ schema: reviewRef, data: { title: 'Trees' } }],
    });

    expect(result).toEqual({ data: {} });
  });

  it('skips mappings for another target schema', () => {
    const result = mapProposals({
      fields: [{ from: 'title', to: 'title' }],
      inputs: [proposal({ title: 'Trees' })],
      to: { type: 'proposal', phaseId: 'other' },
    });

    expect(result).toEqual({ data: {} });
  });

  it('fills fields from mappings of different source schemas', () => {
    const result = mapToSchema({
      mappings: [
        {
          from: proposalRef,
          to: targetRef,
          fields: [{ from: 'title', to: 'title' }],
        },
        {
          from: reviewRef,
          to: targetRef,
          fields: [{ from: 'cost.amount', to: 'budget' }],
        },
      ],
      inputs: [proposal({ title: 'Trees' }), review({ cost: { amount: 50 } })],
      targetSchema: targetRef,
    });

    expect(result.data).toEqual({ title: 'Trees', budget: 50 });
  });

  it('fills a field that two mappings write when their values are equal', () => {
    const result = mapToSchema({
      mappings: [
        {
          from: proposalRef,
          to: targetRef,
          fields: [{ from: 'title', to: 'title' }],
        },
        {
          from: reviewRef,
          to: targetRef,
          fields: [{ from: 'name', to: 'title' }],
        },
      ],
      inputs: [proposal({ title: 'Trees' }), review({ name: 'Trees' })],
      targetSchema: targetRef,
    });

    expect(result.data).toEqual({ title: 'Trees' });
  });

  it('leaves a field empty when two mappings write different values', () => {
    const result = mapToSchema({
      mappings: [
        {
          from: proposalRef,
          to: targetRef,
          fields: [{ from: 'title', to: 'title' }],
        },
        {
          from: reviewRef,
          to: targetRef,
          fields: [{ from: 'name', to: 'title' }],
        },
      ],
      inputs: [proposal({ title: 'Trees' }), review({ name: 'Benches' })],
      targetSchema: targetRef,
    });

    expect(result).toEqual({ data: {} });
  });
});

describe('mapToSchema with an add rule', () => {
  const costTotal: SchemaMapping = {
    from: reviewRef,
    to: targetRef,
    fields: [
      {
        from: {
          operator: 'add',
          operands: [
            { field: 'answers.cost_design.amount' },
            { field: 'answers.cost_construction.amount' },
            { field: 'answers.cost_contingency.amount' },
          ],
        },
        to: 'budget',
      },
    ],
  };

  const usd = (amount: number) => ({ amount, currency: 'USD' });

  const costs = (answers: {
    design?: unknown;
    construction?: unknown;
    contingency?: unknown;
  }): MappingInput =>
    review({
      answers: {
        ...(answers.design === undefined
          ? {}
          : { cost_design: answers.design }),
        ...(answers.construction === undefined
          ? {}
          : { cost_construction: answers.construction }),
        ...(answers.contingency === undefined
          ? {}
          : { cost_contingency: answers.contingency }),
        __overall_recommendation: 'feasible',
      },
    });

  const mapCosts = (inputs: MappingInput[]) =>
    mapToSchema({ mappings: [costTotal], inputs, targetSchema: targetRef });

  it.each([
    { design: 20000, contingency: 20000, construction: 120000, budget: 160000 },
    { contingency: 3600, construction: 18000, budget: 21600 },
    { design: 0, contingency: 5000, construction: 50000, budget: 55000 },
  ])(
    'fills the total of the cost fields of one review: $budget',
    ({ design, construction, contingency, budget }) => {
      const result = mapCosts([
        costs({
          design: design === undefined ? undefined : usd(design),
          construction:
            construction === undefined ? undefined : usd(construction),
          contingency: contingency === undefined ? undefined : usd(contingency),
        }),
      ]);

      expect(result.data).toEqual({ budget });
    },
  );

  it('leaves the field empty for a review without a cost field', () => {
    expect(mapCosts([costs({})])).toEqual({ data: {} });
  });

  it('adds the cost fields of one review', () => {
    const result = mapCosts([
      costs({
        design: usd(50322.58),
        construction: usd(289354.84),
        contingency: usd(50322.58),
      }),
    ]);

    expect(result.data.budget).toBeCloseTo(390000, 6);
  });

  it('leaves the field empty for an amount that is not a number', () => {
    const result = mapCosts([
      costs({
        design: { amount: '1,000', currency: 'USD' },
        construction: usd(100),
      }),
    ]);

    expect(result).toEqual({ data: {} });
  });

  it('leaves the field empty for a money object in place of an amount', () => {
    const result = mapToSchema({
      mappings: [
        {
          from: reviewRef,
          to: targetRef,
          fields: [
            {
              from: {
                operator: 'add',
                operands: [
                  { field: 'answers.cost_design' },
                  { field: 'answers.cost_construction.amount' },
                ],
              },
              to: 'budget',
            },
          ],
        },
      ],
      inputs: [costs({ design: usd(100), construction: usd(200) })],
      targetSchema: targetRef,
    });

    expect(result).toEqual({ data: {} });
  });

  it.each([null, '', Number.NaN, Number.POSITIVE_INFINITY])(
    'leaves the field empty for the amount %j next to a valid amount',
    (amount) => {
      const result = mapCosts([
        costs({ design: { amount, currency: 'USD' }, construction: usd(100) }),
      ]);

      expect(result).toEqual({ data: {} });
    },
  );

  it('skips a cost field whose money value is null', () => {
    const result = mapCosts([costs({ design: null, construction: usd(100) })]);

    expect(result.data).toEqual({ budget: 100 });
  });
});

describe('mapToSchema properties', () => {
  it('generates only mappings the schema accepts', () => {
    fc.assert(
      fc.property(schemaMappingArbitrary, (mapping) => {
        expect(schemaMappingSchema.safeParse(mapping).success).toBe(true);
      }),
    );
  });

  it('fills only keys that a mapping to the target names', () => {
    fc.assert(
      fc.property(mappingScenarioArbitrary, (scenario) => {
        const { data } = mapToSchema(scenario);

        const targetKeys = new Set(
          scenario.mappings
            .filter((mapping) => isSameRef(mapping.to, scenario.targetSchema))
            .flatMap((mapping) => mapping.fields.map((field) => field.to)),
        );
        for (const key of Object.keys(data)) {
          expect(targetKeys).toContain(key);
        }
      }),
    );
  });

  it('does not depend on the order of the inputs', () => {
    fc.assert(
      fc.property(
        mappingScenarioArbitrary.chain((scenario) =>
          fc.record({
            scenario: fc.constant(scenario),
            shuffled: fc.shuffledSubarray(scenario.inputs, {
              minLength: scenario.inputs.length,
            }),
          }),
        ),
        ({ scenario, shuffled }) => {
          expect(mapToSchema({ ...scenario, inputs: shuffled })).toEqual(
            mapToSchema(scenario),
          );
        },
      ),
    );
  });

  it('does not depend on the order of the mappings', () => {
    fc.assert(
      fc.property(
        // Order can only matter where two mappings write the same target.
        mappingScenarioArbitrary
          .map((scenario) => ({
            ...scenario,
            mappings: scenario.mappings.map((mapping) => ({
              ...mapping,
              to: scenario.targetSchema,
            })),
          }))
          .chain((scenario) =>
            fc.record({
              scenario: fc.constant(scenario),
              shuffled: fc.shuffledSubarray(scenario.mappings, {
                minLength: scenario.mappings.length,
              }),
            }),
          ),
        ({ scenario, shuffled }) => {
          expect(mapToSchema({ ...scenario, mappings: shuffled })).toEqual(
            mapToSchema(scenario),
          );
        },
      ),
    );
  });

  it('gives the same result when an input is repeated', () => {
    fc.assert(
      fc.property(
        mappingScenarioArbitrary.chain((scenario) =>
          fc.record({
            scenario: fc.constant(scenario),
            repeated: fc.constantFrom(...scenario.inputs),
          }),
        ),
        ({ scenario, repeated }) => {
          expect(
            mapToSchema({
              ...scenario,
              inputs: [...scenario.inputs, structuredClone(repeated)],
            }),
          ).toEqual(mapToSchema(scenario));
        },
      ),
    );
  });

  it('ignores inputs from a schema that no mapping reads', () => {
    fc.assert(
      fc.property(
        mappingScenarioArbitrary,
        fc.array(sourceDataArbitrary, { minLength: 1, maxLength: 3 }),
        (scenario, unmappedData) => {
          const unmappedInputs = unmappedData.map((data) => ({
            schema: unmappedSchemaRef,
            data,
          }));

          expect(
            mapToSchema({
              ...scenario,
              inputs: [...scenario.inputs, ...unmappedInputs],
            }),
          ).toEqual(mapToSchema(scenario));
        },
      ),
    );
  });

  it('leaves its arguments unchanged and shares no object with them', () => {
    fc.assert(
      fc.property(mappingScenarioArbitrary, (scenario) => {
        const before = structuredClone(scenario);

        const { data } = mapToSchema(scenario);

        expect(scenario).toEqual(before);
        const inputObjects = collectObjects(scenario.inputs);
        for (const value of collectObjects(Object.values(data))) {
          expect(inputObjects.has(value)).toBe(false);
        }
      }),
    );
  });

  it('copies a field exactly when every input holds the same value', () => {
    fc.assert(
      fc.property(
        fieldPathArbitrary,
        fieldKeyArbitrary,
        // A small pool, so inputs often agree.
        fc.array(fc.constantFrom(0, 1, 'a', true), {
          minLength: 1,
          maxLength: 4,
        }),
        (path, to, values) => {
          const { data } = mapToSchema({
            mappings: [
              {
                from: proposalRef,
                to: targetRef,
                fields: [{ from: path, to }],
              },
            ],
            inputs: values.map((value) => proposal(setAtPath({ path, value }))),
            targetSchema: targetRef,
          });

          const [first] = values;
          const agree = values.every((value) =>
            isDeepStrictEqual(value, first),
          );
          expect(data).toEqual(agree ? { [to]: first } : {});
        },
      ),
    );
  });

  it('adds integer operands to their exact sum', () => {
    fc.assert(
      fc.property(
        integerOperandsArbitrary,
        fieldKeyArbitrary,
        (operands, to) => {
          const { data } = mapToSchema({
            mappings: [addMapping({ keys: operands.map(([key]) => key), to })],
            inputs: [proposal(Object.fromEntries(operands))],
            targetSchema: targetRef,
          });

          const sum = operands.reduce((total, [, value]) => total + value, 0);
          expect(data).toEqual({ [to]: sum });
        },
      ),
    );
  });

  it('gives no sum when an operand holds a value that is not a finite number', () => {
    fc.assert(
      fc.property(
        integerOperandsArbitrary,
        fc.oneof(
          fc.string(),
          fc.boolean(),
          fc.constantFrom(null, Number.NaN, Number.POSITIVE_INFINITY),
        ),
        fieldKeyArbitrary,
        ([first, ...rest], invalid, to) => {
          if (first === undefined) {
            throw new Error('The operand arbitrary gave no operand');
          }
          const [invalidKey] = first;
          const keys = [invalidKey, ...rest.map(([key]) => key)];

          const result = mapToSchema({
            mappings: [addMapping({ keys, to })],
            inputs: [
              proposal(Object.fromEntries([[invalidKey, invalid], ...rest])),
            ],
            targetSchema: targetRef,
          });

          expect(result.data).toEqual({});
        },
      ),
    );
  });

  it('never changes the prototype of the result for a __proto__ target', () => {
    fc.assert(
      fc.property(fieldPathArbitrary, (path) => {
        const { data } = mapToSchema({
          // Built by hand: validation rejects this target key.
          mappings: [
            {
              from: proposalRef,
              to: targetRef,
              fields: [{ from: path, to: '__proto__' }],
            },
          ],
          inputs: [proposal(setAtPath({ path, value: { polluted: true } }))],
          targetSchema: targetRef,
        });

        expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
        expect(Object.hasOwn(data, '__proto__')).toBe(true);
        expect(Reflect.get({}, 'polluted')).toBeUndefined();
      }),
    );
  });
});

const integerOperandsArbitrary = fc.uniqueArray(
  fc.tuple(fieldKeyArbitrary, fc.integer({ min: -1e6, max: 1e6 })),
  { selector: ([key]) => key, minLength: 1, maxLength: 4 },
);

const isSameRef = (left: SchemaRef, right: SchemaRef) =>
  left.type === right.type && left.phaseId === right.phaseId;

const addMapping = ({
  keys,
  to,
}: {
  keys: string[];
  to: string;
}): SchemaMapping => ({
  from: proposalRef,
  to: targetRef,
  fields: [
    {
      from: { operator: 'add', operands: keys.map((field) => ({ field })) },
      to,
    },
  ],
});

const collectObjects = (root: unknown): Set<object> => {
  const found = new Set<object>();
  const visit = (value: unknown) => {
    if (typeof value !== 'object' || value === null || found.has(value)) {
      return;
    }
    found.add(value);
    Object.values(value).forEach(visit);
  };
  visit(root);
  return found;
};
