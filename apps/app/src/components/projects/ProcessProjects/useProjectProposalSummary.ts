import type { ListedProject } from '@op/api/encoders';
import { useFormatter } from 'next-intl';

import { formatBudget } from '@/components/decisions/BudgetDisplay';

/**
 * The parts of "{category} · {amount}" that a project from proposals has, as
 * the process tab shows them. Empty from scratch.
 */
export const useProjectProposalSummary = (
  project: Pick<ListedProject, 'categories' | 'amount'>,
): string[] => {
  const format = useFormatter();
  const amount = formatBudget(project.amount);

  return [
    ...(project.categories.length > 0 ? [format.list(project.categories)] : []),
    ...(amount ? [amount] : []),
  ];
};
