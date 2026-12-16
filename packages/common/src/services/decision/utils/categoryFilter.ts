export const getCategoryFilterIds = ({
  categoryId,
  categoryIds,
}: {
  categoryId?: string;
  categoryIds?: string[];
}): string[] => [
  ...new Set([...(categoryId ? [categoryId] : []), ...(categoryIds ?? [])]),
];
