import { type SQL, sql } from 'drizzle-orm';

export function enumToPgEnum<T extends Record<string, string | number>>(
  myEnum: T,
): [string, ...string[]] {
  return Object.values(myEnum).map((value: string | number) => `${value}`) as [
    string,
    ...string[],
  ];
}

/**
 * A check constraint's `IN (...)` list. drizzle-kit renders a check's SQL
 * as text, so the values are inlined as escaped string literals rather than
 * left as bound parameters.
 */
export function sqlInList(values: readonly string[]): SQL {
  return sql
    .join(
      values.map((value) => sql`${value}`),
      sql`, `,
    )
    .inlineParams();
}
