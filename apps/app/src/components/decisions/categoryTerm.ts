export type CategoryTerm = 'category' | 'district';

/**
 * TODO: a hardcoded match on one decision's slug. Per-process terminology
 * configuration should replace it.
 */
export const getCategoryTerm = (
  decisionSlug: string | undefined,
): CategoryTerm => (decisionSlug === 'columbus' ? 'district' : 'category');
