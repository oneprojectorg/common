import { type SQL, and, db, sql } from '@op/db/client';
import { z } from 'zod';

import { CommonError } from '../../../utils';
import {
  assertFormSchemaFilterValid,
  buildFormSchemaFilterCondition,
  buildFormValueContains,
} from './buildFormSchemaFilterCondition';
import type {
  FormSchemaFilter,
  FormSchemaFilterField,
  FormSchemaFilterFieldCounts,
} from './schemas';

const countRowSchema = z.record(z.string(), z.number().int().nonnegative());

/**
 * Counts each option of each field over `scope`. A field's counts apply the
 * selection of every other field, not its own. One scan of `scope` for all
 * counts.
 */
export async function getFormSchemaFilterCounts({
  fields,
  filter,
  values,
  scope,
}: {
  fields: FormSchemaFilterField[];
  filter: FormSchemaFilter;
  /** jsonb expression over `scope` that holds the form values keyed by property key. */
  values: SQL;
  /** The list's FROM body, joins and WHERE included, without the form filter. */
  scope: SQL;
}): Promise<FormSchemaFilterFieldCounts[]> {
  assertFormSchemaFilterValid({ fields, filter });

  const probes = fields.flatMap((field) => {
    const otherFieldsCondition = buildFormSchemaFilterCondition({
      fields,
      filter: Object.fromEntries(
        Object.entries(filter).filter(([key]) => key !== field.key),
      ),
      values,
    });
    return field.options.map((option) =>
      and(
        otherFieldsCondition,
        buildFormValueContains({ values, key: field.key, value: option.value }),
      ),
    );
  });

  if (probes.length === 0) {
    return [];
  }

  const aggregates = probes.map(
    (probe, index) =>
      sql`(count(*) FILTER (WHERE ${probe}))::int AS ${sql.identifier(`c${index}`)}`,
  );
  const [row] = await db.execute(
    sql`SELECT ${sql.join(aggregates, sql`, `)} FROM ${scope}`,
  );
  const counts = countRowSchema.parse(row);

  let offset = 0;
  return fields.map((field) => {
    const fieldOffset = offset;
    offset += field.options.length;
    return {
      ...field,
      options: field.options.map((option, index) => ({
        ...option,
        count: getCount({ counts, column: `c${fieldOffset + index}` }),
      })),
    };
  });
}

function getCount({
  counts,
  column,
}: {
  counts: Record<string, number>;
  column: string;
}): number {
  const count = counts[column];
  if (count === undefined) {
    throw new CommonError(`The filter count query returned no ${column}`);
  }
  return count;
}
