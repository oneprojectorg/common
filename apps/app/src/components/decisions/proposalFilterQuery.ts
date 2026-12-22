import { ProposalFilter, ProposalStatus } from '@op/api/encoders';

export const ALL_CATEGORIES = 'all-categories';

export interface ProposalFilterItem {
  id: ProposalFilter;
  label: string;
  isDisabled?: boolean;
}

const TAB_BAR_FILTERS: readonly ProposalFilter[] = [
  ProposalFilter.MY_CATEGORY,
  ProposalFilter.ALL,
  ProposalFilter.MY_PROPOSALS,
  ProposalFilter.MY_BALLOT,
];

export const PROPOSAL_STATUS_VALUES = ['all', 'not-advanced', 'liked'] as const;

export type ProposalStatusFilter = (typeof PROPOSAL_STATUS_VALUES)[number];

// A multiple of three, to fill the grid rows evenly.
export const PROPOSALS_PAGE_LIMIT = 24;

export type ProposalQueryParams = {
  processInstanceId: string;
  categoryIds?: string[];
  search?: string;
  submittedByProfileId?: string;
  votedByProfileId?: string;
  likedByProfileId?: string;
  status?: ProposalStatus;
  /** "Not advanced": rejected, plus (for admins) what earlier phases left behind. */
  notAdvanced?: boolean;
  dir: 'asc' | 'desc';
  limit: number;
  phase?: 'results';
};

interface ResolvedFilters {
  availableFilters: ProposalFilterItem[];
  proposalFilter: ProposalFilter;
  proposalStatus: ProposalStatusFilter;
}

export const resolveFilters = ({
  everyFilter,
  tabsOwnAudience,
  pinnedFilter,
  filterParam,
  initialFilter,
  hasVoted,
  hasEnrolledTerm,
  statusParam,
  availableStatuses,
}: {
  everyFilter: ProposalFilterItem[];
  tabsOwnAudience: boolean;
  pinnedFilter: ProposalFilter | undefined;
  filterParam: ProposalFilter | null;
  initialFilter: ProposalFilter | undefined;
  hasVoted: boolean;
  /** The voter finished enrolment with a taxonomy term. */
  hasEnrolledTerm: boolean;
  statusParam: ProposalStatusFilter | null;
  /** Statuses the reader can pick; Liked needs a profile. */
  availableStatuses: readonly ProposalStatusFilter[];
}): ResolvedFilters => {
  const availableFilters = tabsOwnAudience
    ? everyFilter.filter((filter) => TAB_BAR_FILTERS.includes(filter.id))
    : everyFilter;

  // A cast ballot outranks the term: once a voter has voted, what they chose
  // is what they came back to see, and every pick on it already lies in their
  // term. Before voting, an enrolled voter starts on their term's proposals,
  // the only ones their ballot can hold. An explicit `?filter=` beats both.
  const defaultFilter = hasVoted
    ? ProposalFilter.MY_BALLOT
    : hasEnrolledTerm
      ? ProposalFilter.MY_CATEGORY
      : ProposalFilter.ALL;
  const requested =
    pinnedFilter ?? filterParam ?? initialFilter ?? defaultFilter;

  const proposalFilter =
    availableFilters.find(
      (filter) => filter.id === requested && !filter.isDisabled,
    )?.id ?? ProposalFilter.ALL;

  // `?filter=rejected` predates the status axis; it yields to an explicit pick.
  const legacyRejected =
    tabsOwnAudience && filterParam === ProposalFilter.REJECTED;

  let proposalStatus: ProposalStatusFilter = 'all';
  if (statusParam && availableStatuses.includes(statusParam)) {
    proposalStatus = statusParam;
  } else if (legacyRejected) {
    proposalStatus = 'not-advanced';
  }

  return { availableFilters, proposalFilter, proposalStatus };
};

// `ignoreAudience` excludes a pinned filter, which cannot be cleared.
export const isFilterActive = (
  params: ProposalQueryParams,
  { ignoreAudience = false }: { ignoreAudience?: boolean } = {},
): boolean =>
  Boolean(
    params.search ||
    params.categoryIds?.length ||
    params.status ||
    params.notAdvanced ||
    params.likedByProfileId ||
    (!ignoreAudience &&
      (params.submittedByProfileId || params.votedByProfileId)),
  );

export const hasPendingChange = (pairs: [string, string][]): boolean =>
  pairs.some(([applied, live]) => applied !== live);

interface QueryParamsInput {
  instanceId: string;
  phase: 'results' | undefined;
  currentProfileId: string | undefined;
  /** The voter's enrolled taxonomy term, for `MY_CATEGORY`. */
  enrolledTermId?: string;
  categories: string[];
  search: string;
  sortOrder: string;
  filter: ProposalFilter;
  status: ProposalStatusFilter;
}

export const buildQueryParams = ({
  instanceId,
  phase,
  currentProfileId,
  enrolledTermId,
  categories,
  search,
  sortOrder,
  filter,
  status,
}: QueryParamsInput): ProposalQueryParams => {
  const params: ProposalQueryParams = {
    processInstanceId: instanceId,
    dir: sortOrder === 'newest' ? 'desc' : 'asc',
    limit: PROPOSALS_PAGE_LIMIT,
    phase,
  };

  // The term tab replaces any `?category=` pick rather than ANDing with it:
  // the category sheet is hidden on that tab, so a stale pick there would
  // narrow the list with no visible control to undo it.
  if (filter === ProposalFilter.MY_CATEGORY && enrolledTermId) {
    params.categoryIds = [enrolledTermId];
  } else if (categories.length > 0) {
    params.categoryIds = categories;
  }

  // Blank is omitted to keep the untouched query key.
  if (search) {
    params.search = search;
  }

  // The two axes are separate params; the endpoint ANDs them.
  if (filter === ProposalFilter.MY_PROPOSALS && currentProfileId) {
    params.submittedByProfileId = currentProfileId;
  } else if (filter === ProposalFilter.MY_BALLOT && currentProfileId) {
    params.votedByProfileId = currentProfileId;
  }

  // Liked is a status-axis pick where tabs own the audience, and an audience
  // pick in the combined select.
  if (
    (status === 'liked' || filter === ProposalFilter.LIKED) &&
    currentProfileId
  ) {
    params.likedByProfileId = currentProfileId;
  }

  // The results phase already spans every phase, so it filters on rejection
  // alone.
  if (status === 'not-advanced' || filter === ProposalFilter.REJECTED) {
    if (phase === 'results') {
      params.status = ProposalStatus.REJECTED;
    } else {
      params.notAdvanced = true;
    }
  }

  return params;
};
