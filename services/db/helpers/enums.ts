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
 * A check constraint's `IN (...)` list, written as literals: drizzle-kit
 * renders a check's SQL verbatim, so bound parameters would not survive.
 */
export function sqlInList(values: readonly string[]): SQL {
  return sql.raw(values.map((value) => `'${value}'`).join(', '));
}
