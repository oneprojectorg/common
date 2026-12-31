/**
 * Whether a query is long enough for a search endpoint whose input is
 * `z.string().min(minLength)`. Zod counts code points, not UTF-16 units, so
 * one emoji is one character here too.
 */
export function isSearchQueryLongEnough(query: string, minLength = 2): boolean {
  return Array.from(query).length >= minLength;
}
