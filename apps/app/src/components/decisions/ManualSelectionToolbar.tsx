'use client';

import type { SelectionSortOrder } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { CategoryFilterSelect } from './CategoryFilterSelect';
import { FilterBarEnd, FilterBarSelect } from './FilterBar';
import { ProposalCount } from './ProposalCount';
import { StickyFilterBar } from './StickyFilterBar';

interface Category {
  id: string;
  name: string;
}

export type SortOrder = SelectionSortOrder;

export interface SelectionFilters {
  selectedCategory: string;
  sortOrder: SortOrder;
}

interface ManualSelectionToolbarProps {
  count: number;
  /** Offer the selection count's own order. */
  hasFundingOrder?: boolean;
  categories: Category[];
  filters: SelectionFilters;
  onChange: (patch: Partial<SelectionFilters>) => void;
  /** Px offset where the bar pins (clears the floating phase toggle). */
  pinOffset?: number;
}

export const ManualSelectionToolbar = ({
  count,
  hasFundingOrder = false,
  categories,
  filters,
  onChange,
  pinOffset,
}: ManualSelectionToolbarProps) => {
  const t = useTranslations();
  const { selectedCategory, sortOrder } = filters;
  const fundingOption: { id: SortOrder; label: string } = {
    id: 'funding',
    label: t('decisions.review.sortFundingOrder'),
  };

  return (
    <StickyFilterBar pinOffset={pinOffset}>
      <ProposalCount count={count} />
      <FilterBarEnd>
        <CategoryFilterSelect
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={(category) =>
            onChange({ selectedCategory: category })
          }
        />
        <FilterBarSelect
          value={sortOrder}
          onChange={(key) => onChange({ sortOrder: key })}
          label={t('decisions.proposals.sortProposalsLabel')}
          items={[
            ...(hasFundingOrder ? [fundingOption] : []),
            { id: 'votes', label: t('decisions.review.sortMostVotes') },
            { id: 'newest', label: t('decisions.proposals.sortNewestOption') },
            { id: 'oldest', label: t('decisions.proposals.sortOldestOption') },
          ]}
        />
      </FilterBarEnd>
    </StickyFilterBar>
  );
};
