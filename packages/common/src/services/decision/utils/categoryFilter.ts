/** Every category a list filter asks for, from the single and the many-category input, without repeats. */
export const getCategoryFilterIds = ({
  categoryId,
  categoryIds,
}: {
  categoryId?: string;
  categoryIds?: string[];
}): string[] => [
  ...new Set([...(categoryId ? [categoryId] : []), ...(categoryIds ?? [])]),
];
