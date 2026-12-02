import { GLOBAL_USER_IDS } from '@op/core';
import { SQL, and, eq, gt, lt, notInArray, or, sql } from 'drizzle-orm';
import { AnyPgColumn, PgColumn } from 'drizzle-orm/pg-core';

import { CommonError } from './error';

/** Standard sort direction type for database queries */
export type SortDir = 'asc' | 'desc';

/**
 * Excludes the global access-control sentinel users (e.g. GLOBAL_USER_PUBLIC)
 * from a user/member listing. The public-access grant is anchored on real
 * `users` / `profile_users` rows for these sentinels, so any query that
 * surfaces those rows to people (or counts them) must drop them or they leak
 * as ghost participants. Pass the query's `authUserId` column.
 */
export const excludeGlobalUsers = (authUserIdColumn: AnyPgColumn): SQL =>
  notInArray(authUserIdColumn, [...GLOBAL_USER_IDS]);

// Cursor utilities
type GenericCursor = {
  date: Date;
  id: string;
};

export const decodeCursor = <T = GenericCursor>(cursor: string): T => {
  try {
    return JSON.parse(Buffer.from(cursor, 'base64').toString()) as T;
  } catch {
    throw new CommonError('Invalid cursor');
  }
};

export const encodeCursor = <T = GenericCursor>(cursor: NoInfer<T>): string => {
  return Buffer.from(JSON.stringify(cursor)).toString('base64');
};

export const getGenericCursorCondition = ({
  columns,
  cursor,
}: {
  columns: { id: PgColumn; date: PgColumn };
  cursor?: GenericCursor;
}) => {
  return cursor
    ? or(
        lt(columns.date, cursor.date),
        and(eq(columns.date, cursor.date), lt(columns.id, cursor.id)),
      )
    : undefined;
};

type Cursor = {
  value: string | Date;
  id?: string;
};

/**
 * Creates a cursor condition that works with any column type and direction.
 * For descending order: get items where value < cursor OR (value = cursor AND id < cursor.id)
 * For ascending order: get items where value > cursor OR (value = cursor AND id > cursor.id)
 *
 * If tieBreakerColumn is not provided, only the primary column comparison is used.
 * This is suitable for columns with high cardinality (like timestamps) where collisions are rare.
 */
export function getCursorCondition(args: {
  column: PgColumn;
  tieBreakerColumn?: PgColumn;
  cursor: Cursor;
  direction: 'asc' | 'desc';
}): SQL;
export function getCursorCondition(args: {
  column: PgColumn;
  tieBreakerColumn?: PgColumn;
  cursor?: Cursor;
  direction: 'asc' | 'desc';
}): SQL | undefined;
export function getCursorCondition({
  column,
  tieBreakerColumn,
  cursor,
  direction,
}: {
  column: PgColumn;
  tieBreakerColumn?: PgColumn;
  cursor?: Cursor;
  direction: 'asc' | 'desc';
}): SQL | undefined {
  if (!cursor) {
    return undefined;
  }

  const compareFn = direction === 'asc' ? gt : lt;

  if (!tieBreakerColumn || !cursor.id) {
    return compareFn(column, cursor.value);
  }

  return or(
    compareFn(column, cursor.value),
    and(eq(column, cursor.value), compareFn(tieBreakerColumn, cursor.id)),
  )!;
}

// `websearch_to_tsquery` yields zero lexemes for stop words and bare
// punctuation ('the', '%%'), and concatenating ':*' onto its empty text is a
// tsquery syntax error. NULLIF turns that case into NULL, which matches no row.
export const prefixWebsearchQuery = ({
  config,
  query,
}: {
  config: 'english' | 'simple';
  query: string;
}): SQL =>
  sql`to_tsquery(${config}::regconfig, (NULLIF(websearch_to_tsquery('english', ${query})::text, '') || ':*'))`;

export const constructTextSearch = ({
  column,
  query,
}: {
  column: PgColumn;
  query: string;
}) =>
  sql`to_tsvector('english', ${column}) @@to_tsquery('english', ${query.trim().replaceAll(' ', '\\ ') + ':*'})`;
