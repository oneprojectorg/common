import fc from 'fast-check';

import type {
  FieldMapping,
  MappingInput,
  SchemaMapping,
  SchemaRef,
} from '../../src/schemaMapping/schema';

// A small pool, so mapping paths and data keys collide. Independent random
// strings almost never would, and the mapping would read nothing.
const FIELD_KEYS = ['title', 'budget', 'cost', 'amount', 'location', 'score'];

export const fieldKeyArbitrary = fc.constantFrom(...FIELD_KEYS);

export const fieldPathArbitrary = fc
  .array(fieldKeyArbitrary, { minLength: 1, maxLength: 3 })
  .map((segments) => segments.join('.'));

export const schemaRefArbitrary: fc.Arbitrary<SchemaRef> = fc.record({
  type: fc.constantFrom('proposal', 'review'),
  phaseId: fc.constantFrom('submission', 'review', 'ballot'),
});

// No mapping reads from this schema, because its phase is outside the pool.
export const unmappedSchemaRef: SchemaRef = {
  type: 'review',
  phaseId: 'unmapped',
};

const addFieldsArbitrary: fc.Arbitrary<Exclude<FieldMapping['from'], string>> =
  fc.record({
    operator: fc.constant('add'),
    operands: fc.array(fc.record({ field: fieldPathArbitrary }), {
      minLength: 1,
      maxLength: 3,
    }),
  });

export const fieldMappingArbitrary: fc.Arbitrary<FieldMapping> = fc.record({
  from: fc.oneof(fieldPathArbitrary, addFieldsArbitrary),
  to: fieldKeyArbitrary,
});

export const schemaMappingArbitrary: fc.Arbitrary<SchemaMapping> = fc.record({
  from: schemaRefArbitrary,
  to: schemaRefArbitrary,
  fields: fc.array(fieldMappingArbitrary, { minLength: 1, maxLength: 4 }),
});

export const presentValueArbitrary = fc.oneof(
  fc.integer({ min: -1000, max: 1000 }),
  fc.string({ minLength: 1, maxLength: 6 }),
  fc.boolean(),
);

// The mapper skips these, so data must hold them to exercise the skip.
const emptyValueArbitrary = fc.constantFrom(null, '');

// Form data arrives as JSON, so every object has the normal prototype.
const { sourceData: sourceDataArbitrary } = fc.letrec<{
  sourceData: Record<string, unknown>;
  value: unknown;
}>((tie) => ({
  sourceData: fc.dictionary(fieldKeyArbitrary, tie('value'), {
    maxKeys: 4,
    noNullPrototype: true,
  }),
  value: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    presentValueArbitrary,
    emptyValueArbitrary,
    tie('sourceData'),
  ),
}));

export { sourceDataArbitrary };

export const mappingInputArbitrary: fc.Arbitrary<MappingInput> = fc.record({
  schema: schemaRefArbitrary,
  data: sourceDataArbitrary,
});

export const setAtPath = ({
  path,
  value,
}: {
  path: string;
  value: unknown;
}): Record<string, unknown> => writeAtPath({ data: {}, path, value });

const writeAtPath = ({
  data,
  path,
  value,
}: {
  data: Record<string, unknown>;
  path: string;
  value: unknown;
}): Record<string, unknown> => {
  const [key = '', ...rest] = path.split('.');
  if (rest.length === 0) {
    return { ...data, [key]: value };
  }
  const child = data[key];
  return {
    ...data,
    [key]: writeAtPath({
      data: isRecord(child) ? child : {},
      path: rest.join('.'),
      value,
    }),
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export type MappingScenario = {
  mappings: SchemaMapping[];
  inputs: MappingInput[];
  targetSchema: SchemaRef;
};

// The target and every input schema come from the mappings, and each input
// holds values at paths the mappings read. Free choices would mostly match no
// mapping and map to an empty result.
export const mappingScenarioArbitrary: fc.Arbitrary<MappingScenario> = fc
  .array(schemaMappingArbitrary, { minLength: 1, maxLength: 3 })
  .chain((mappings) =>
    fc.constantFrom(...mappings).chain((targetMapping) =>
      fc.record({
        mappings: fc.constant(mappings),
        targetSchema: fc.constant(targetMapping.to),
        inputs: fc.array(
          fc.record({
            schema: fc.oneof(
              { arbitrary: fc.constant(targetMapping.from), weight: 3 },
              {
                arbitrary: fc.constantFrom(
                  ...mappings.map((mapping) => mapping.from),
                ),
                weight: 1,
              },
            ),
            data: dataAtPathsArbitrary(readPaths(mappings)),
          }),
          { minLength: 1, maxLength: 4 },
        ),
      }),
    ),
  );

// A small pool, so inputs often agree on a value.
const scenarioValueArbitrary = fc.oneof(
  fc.constantFrom(0, 1, 'a'),
  presentValueArbitrary,
  emptyValueArbitrary,
);

const dataAtPathsArbitrary = (paths: string[]) =>
  fc
    .record({
      noise: sourceDataArbitrary,
      writes: fc.subarray(paths).chain((chosen) =>
        fc.tuple(
          ...chosen.map((path) =>
            fc.record({
              path: fc.constant(path),
              value: scenarioValueArbitrary,
            }),
          ),
        ),
      ),
    })
    .map(({ noise, writes }) =>
      writes.reduce(
        (data, { path, value }) => writeAtPath({ data, path, value }),
        noise,
      ),
    );

const readPaths = (mappings: SchemaMapping[]): string[] => [
  ...new Set(
    mappings.flatMap((mapping) =>
      mapping.fields.flatMap(({ from }) =>
        typeof from === 'string'
          ? [from]
          : from.operands.map(({ field }) => field),
      ),
    ),
  ),
];
