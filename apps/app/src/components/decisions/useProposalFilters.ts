'use client';

import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { type InstancePhaseData, ProposalFilter } from '@op/api/encoders';
import { isVotingPhase } from '@op/common/client';
import {
  parseAsArrayOf,
  parseAsString,
  parseAsStringLiteral,
  useQueryState,
} from 'nuqs';
import { useCallback, useDeferredValue, useMemo } from 'react';

import {
  PROPOSAL_STATUS_VALUES,
  type ProposalQueryParams,
  buildQueryParams,
  hasPendingChange,
  isFilterActive,
  resolveFilters,
} from './proposalFilterQuery';
import {
  useProposalFilterItems,
  useProposalStatusItems,
} from './useProposalFilterItems';
import { useSearchParam } from './useSearchParam';
import { getEnrolledTerm } from './voterEnrolment/enrolledTerm';

const PROPOSAL_FILTER_VALUES = Object.values(ProposalFilter);
const NO_CATEGORIES: string[] = [];
const CATEGORY_KEY_SEPARATOR = ',';

interface ProposalFilterOptions {
  instanceId: string;
  phase?: 'results';
  initialFilter?: ProposalFilter;
  showFilterTabs?: boolean;
  pinnedFilter?: ProposalFilter;
  /** The term tab exists only on a voting phase. */
  currentPhase?: InstancePhaseData;
}

// Complexity here is the hook calls; the branching lives in
// `proposalFilterQuery`, which is unit tested.
// fallow-ignore-next-line complexity
export const useProposalFilters = ({
  instanceId,
  phase,
  initialFilter,
  showFilterTabs,
  pinnedFilter,
  currentPhase,
}: ProposalFilterOptions) => {
  const { user } = useUser();
  const currentProfileId = user?.currentProfile?.id;

  const isBallot =
    phase !== 'results' && !!currentPhase && isVotingPhase(currentPhase);

  // One batch, so nothing suspends on its own and fetches after the rest
  // land. The enrolment is read only where it prefilters: on the ballot,
  // which the ballot provider then reads from the cache.
  const [[voteStatus, { items: categories }, voterEnrolment]] =
    trpc.useSuspenseQueries((t) =>
      isBallot
        ? [
            t.decision.getVotingStatus({ processInstanceId: instanceId }),
            t.decision.getCategories({ processInstanceId: instanceId }),
            t.decision.getVoterEnrolment({ processInstanceId: instanceId }),
          ]
        : [
            t.decision.getVotingStatus({ processInstanceId: instanceId }),
            t.decision.getCategories({ processInstanceId: instanceId }),
          ],
    );
  const hasVoted = voteStatus?.hasVoted ?? false;
  const enrolledTerm = voterEnrolment ? getEnrolledTerm(voterEnrolment) : null;

  const [categoryParam, setSelectedCategories] = useQueryState(
    'category',
    parseAsArrayOf(parseAsString, CATEGORY_KEY_SEPARATOR).withDefault(
      NO_CATEGORIES,
    ),
  );
  const selectedCategories = categoryParam.filter((id) =>
    categories.some((category) => category.id === id),
  );
  const categoryKey = selectedCategories.join(CATEGORY_KEY_SEPARATOR);
  const [sortOrder, setSortOrder] = useQueryState(
    'sort',
    parseAsString.withDefault('newest'),
  );
  const {
    search,
    setSearch,
    debouncedSearch,
    appliedSearch,
    isSearchPending: isSearchFetching,
  } = useSearchParam({ key: 'q' });
  const [filterParam, setProposalFilter] = useQueryState(
    'filter',
    parseAsStringLiteral(PROPOSAL_FILTER_VALUES),
  );
  const [statusParam, setStatusFilter] = useQueryState(
    'proposalStatus',
    parseAsStringLiteral(PROPOSAL_STATUS_VALUES),
  );

  const tabsOwnAudience = showFilterTabs || pinnedFilter !== undefined;

  const statusItems = useProposalStatusItems({ currentProfileId });

  const { availableFilters, proposalFilter, proposalStatus } = resolveFilters({
    everyFilter: useProposalFilterItems({
      hasVoted,
      currentProfileId,
      enrolledTerm,
    }),
    tabsOwnAudience,
    pinnedFilter,
    filterParam,
    initialFilter,
    hasVoted,
    hasEnrolledTerm: enrolledTerm !== null,
    statusParam,
    availableStatuses: statusItems.map((item) => item.id),
  });

  // Non-urgent, or the suspense boundary swaps the bar (and focus) for a
  // skeleton. One primitive per call: `useDeferredValue` uses `Object.is`.
  const appliedCategoryKey = useDeferredValue(categoryKey);
  const appliedSortOrder = useDeferredValue(sortOrder);
  const appliedFilter = useDeferredValue(proposalFilter);
  const appliedStatus = useDeferredValue(proposalStatus);

  const isFilterFetching = hasPendingChange([
    [appliedSearch, debouncedSearch],
    [appliedCategoryKey, categoryKey],
    [appliedSortOrder, sortOrder],
    [appliedFilter, proposalFilter],
    [appliedStatus, proposalStatus],
  ]);

  const queryParams = useMemo(
    () =>
      buildQueryParams({
        instanceId,
        phase,
        currentProfileId,
        enrolledTermId: enrolledTerm?.id,
        categories: appliedCategoryKey
          ? appliedCategoryKey.split(CATEGORY_KEY_SEPARATOR)
          : NO_CATEGORIES,
        search: appliedSearch,
        sortOrder: appliedSortOrder,
        filter: appliedFilter,
        status: appliedStatus,
      }),
    [
      instanceId,
      phase,
      currentProfileId,
      enrolledTerm?.id,
      appliedCategoryKey,
      appliedSearch,
      appliedSortOrder,
      appliedFilter,
      appliedStatus,
    ],
  );

  // Applied, not live: the controls flash "no proposals yet" for a frame when
  // clearing a filter that returned nothing.
  const hasActiveFilter = isFilterActive(queryParams);
  const canClearFilters = isFilterActive(queryParams, {
    ignoreAudience: pinnedFilter !== undefined,
  });

  const clearFilters = useCallback(() => {
    setSearch('');
    setSelectedCategories(null);
    setStatusFilter('all');
    // Pinned, this would write a `filter` param nothing here reads.
    if (pinnedFilter === undefined) {
      setProposalFilter(ProposalFilter.ALL);
    }
  }, [
    setSearch,
    setSelectedCategories,
    setStatusFilter,
    setProposalFilter,
    pinnedFilter,
  ]);

  const isLeadingFilterActive =
    proposalStatus !== 'all' ||
    (!tabsOwnAudience && proposalFilter !== ProposalFilter.ALL);
  // The term tab hides the category picks and the query ignores them, so they
  // count for nothing there.
  const isCategoryPickHidden = proposalFilter === ProposalFilter.MY_CATEGORY;
  const activeFilterCount =
    Number(isLeadingFilterActive) +
    (isCategoryPickHidden ? 0 : selectedCategories.length);

  const clearSheetFilters = useCallback(() => {
    setSelectedCategories(null);
    setStatusFilter('all');
    if (!tabsOwnAudience) {
      setProposalFilter(ProposalFilter.ALL);
    }
  }, [
    tabsOwnAudience,
    setSelectedCategories,
    setStatusFilter,
    setProposalFilter,
  ]);

  // Follows the applied filter, not the live tab, so the count line and the
  // empty state name the term only once its results are the ones on screen.
  const appliedTerm =
    appliedFilter === ProposalFilter.MY_CATEGORY ? enrolledTerm : null;

  return {
    queryParams,
    voteStatus,
    appliedTerm,
    isCategoryPickHidden,
    availableFilters,
    statusItems,
    tabsOwnAudience,
    proposalFilter,
    setProposalFilter,
    proposalStatus,
    setStatusFilter,
    selectedCategories,
    setSelectedCategories,
    sortOrder,
    setSortOrder,
    search,
    setSearch,
    isSearchFetching,
    isFilterFetching,
    hasActiveFilter,
    canClearFilters,
    clearFilters,
    activeFilterCount,
    clearSheetFilters,
  };
};

export type { ProposalQueryParams };

export type ProposalFilterState = ReturnType<typeof useProposalFilters>;
