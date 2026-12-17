import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../../utils';
import { buildFormSchemaFilterCondition } from './buildFormSchemaFilterCondition';
import type { FormSchemaFilterField } from './schemas';

const fields: FormSchemaFilterField[] = [
  {
    key: 'feasible',
    title: 'Feasible',
    multiple: false,
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
    ],
  },
  {
    key: 'impact',
    title: 'Impact',
    multiple: false,
    options: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
    ],
  },
];

const values = sql`"answers"`;

const render = (
  condition: ReturnType<typeof buildFormSchemaFilterCondition>,
) => (condition ? new PgDialect().sqlToQuery(condition) : undefined);

describe('buildFormSchemaFilterCondition', () => {
  it('returns no condition for an empty filter', () => {
    expect(
      buildFormSchemaFilterCondition({ fields, filter: {}, values }),
    ).toBeUndefined();
  });

  it('joins the values of one field with OR, the fields with AND, and binds keys and values as parameters', () => {
    const query = render(
      buildFormSchemaFilterCondition({
        fields,
        filter: { impact: [2], feasible: ['yes', 'no'] },
        values,
      }),
    );

    expect(query?.sql).toBe(
      '(((("answers") -> $1::text) @> $2::jsonb or (("answers") -> $3::text) @> $4::jsonb) and (("answers") -> $5::text) @> $6::jsonb)',
    );
    expect(query?.params).toEqual([
      'feasible',
      '"yes"',
      'feasible',
      '"no"',
      'impact',
      '2',
    ]);
  });

  it('rejects a key that the fields do not have', () => {
    expect(() =>
      buildFormSchemaFilterCondition({
        fields,
        filter: { budget: ['yes'] },
        values,
      }),
    ).toThrow(ValidationError);
  });

  it('rejects a value that the field does not have, also when only its JSON type differs', () => {
    expect(() =>
      buildFormSchemaFilterCondition({
        fields,
        filter: { impact: ['2'] },
        values,
      }),
    ).toThrow(ValidationError);
  });
});
