import { type SQL, and, or, sql } from 'drizzle-orm';

import { ValidationError } from '../../../utils';
import type {
  FormSchemaFilter,
  FormSchemaFilterField,
  FormSchemaFilterValue,
} from './schemas';

/**
 * The SQL condition for `filter` over `values`, a jsonb expression that holds
 * the form values keyed by property key. Undefined when `filter` is empty.
 * Throws a `ValidationError` for a key or a value that `fields` do not have.
 */
export function buildFormSchemaFilterCondition({
  fields,
  filter,
  values,
}: {
  fields: FormSchemaFilterField[];
  filter: FormSchemaFilter;
  values: SQL;
}): SQL | undefined {
  assertFormSchemaFilterValid({ fields, filter });

  const clauses = fields.flatMap((field) => {
    const selected = filter[field.key];
    if (!selected) {
      return [];
    }
    return [
      or(
        ...selected.map((value) =>
          buildFormValueContains({ values, key: field.key, value }),
        ),
      ),
    ];
  });

  return and(...clauses);
}

/** Matches a scalar answer equal to `value` and an array answer that holds it. */
export function buildFormValueContains({
  values,
  key,
  value,
}: {
  values: SQL;
  key: string;
  value: FormSchemaFilterValue;
}): SQL {
  return sql`((${values}) -> ${key}::text) @> ${JSON.stringify(value)}::jsonb`;
}

export function assertFormSchemaFilterValid({
  fields,
  filter,
}: {
  fields: FormSchemaFilterField[];
  filter: FormSchemaFilter;
}): void {
  const fieldsByKey = new Map(fields.map((field) => [field.key, field]));

  for (const [key, selected] of Object.entries(filter)) {
    const field = fieldsByKey.get(key);
    if (!field) {
      throw new ValidationError(`The form has no filter field "${key}"`);
    }
    for (const value of selected) {
      if (!field.options.some((option) => option.value === value)) {
        throw new ValidationError(
          `The field "${key}" has no option ${JSON.stringify(value)}`,
        );
      }
    }
  }
}
