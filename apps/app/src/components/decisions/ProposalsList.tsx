'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useIsMobile } from '@/hooks/useIsMobile';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { trpc } from '@op/api/client';
import {
  type DecisionAccess,
  type InstancePhaseData,
  ProposalFilter,
} from '@op/api/encoders';
import {
  type Proposal,
  ProposalReviewRequestState,
  isReviewPhase,
  isVotingPhase,
  nextCursor,
} from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { cn } from '@op/sense/lib/utils';
import { usePostHog } from 'posthog-js/react';
import {
  type ReactNode,
  type RefCallback,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';

import { useTranslations } from '@/lib/i18n';

import { FilterBarEnd, type FilterBarSelectControl } from './FilterBar';
import { MobileViewSwitch } from './MobileViewSwitch';
import { NoProposalsInTerm } from './NoProposalsInTerm';
import { PhaseProposalsExportAction } from './PhaseProposalsExportAction';
import { ProposalBrowseCard } from './ProposalBrowseCard';
import { ProposalCardDialogProvider } from './ProposalCardDialogContext';
import {
  type ProposalFilterExtraTab,
  ProposalFilterTabs,
} from './ProposalFilterTabs';
import {
  ProposalCardSkeleton,
  ProposalListSkeletonGrid,
} from './ProposalListSkeleton';
import { ProposalViewToggle } from './ProposalViewToggle';
import { ProposalsFeedView } from './ProposalsFeedView';
import {
  MyProposalsHeader,
  ProposalsListHeader,
} from './ProposalsFilterBarParts';
import { NoProposalsFound, ProposalsGrid } from './ProposalsGrid';
import {
  type ProposalControls,
  ProposalsListToolbar,
} from './ProposalsListToolbar';
import {
  ProposalsMapView,
  ProposalsMapWithLocations,
} from './ProposalsMapView';
import { StickyFilterBar, getScrollParent } from './StickyFilterBar';
import {
  VotingBallotBarSpacer,
  VotingBallotProvider,
} from './VotingBallotProvider';
import { VotingProposalCard } from './VotingProposalCard';
import { proposalHref } from './proposalHrefs';
import { useReportProposalsForReviewDecoration } from './proposalReviewDecoration';
import {
  BROWSE_VIEWS_WITHOUT_FEED,
  PROPOSAL_VIEWS,
  type ProposalView,
} from './proposalViews';
import {
  type ProposalFilterState,
  type ProposalQueryParams,
  useProposalFilters,
} from './useProposalFilters';
import { useProposalViewMode } from './useProposalViewMode';

export interface ProposalsListProps {
  slug: string;
  instanceId: string;
  /** Decision profile slug for building proposal links */
  decisionSlug?: string;
  /** Role-based capabilities for the current user. */
  permissions?: DecisionAccess | null;
  /** Override the default proposal filter */
  initialFilter?: ProposalFilter;
  /** When set to 'results', all proposals are returned as non-editable */
  phase?: 'results';
  /** Current phase; capability flags are derived from `rules`. */
  currentPhase?: InstancePhaseData;
  /** When true, new proposals are hidden by default in the current phase. */
  proposalsHidden?: boolean;
  /** Opt-in: a surface with its own tab row would stack two. */
  showFilterTabs?: boolean;
  /** A tab after the filter tabs; needs `showFilterTabs`. */
  extraTab?: ProposalFilterExtraTab;
  /**
   * The caller's tab row owns the audience axis: no tab bar here, and the
   * filter comes from this rather than the URL.
   */
  pinnedFilter?: ProposalFilter;
  /**
   * Replaces the "N proposals" count in the filter bar; receives the count for
   * the active filter. The admin review surface titles itself
   * "Proposals in review · N".
   */
  header?: (count: number) => ReactNode;
  /**
   * Px offset where the sticky filter bar pins. Decision-view passes a larger
   * value to clear the Overview/Current toggle; other routes use the default.
   */
  pinOffset?: number;
  /** An admin of the process: the export covers the whole process, not the current phase. */
  canExportProcess?: boolean;
}

export type ProposalsLoaderRenderProps = {
  allProposals: Proposal[];
  /** Full server-side proposal count for the active filter, independent of how many pages are loaded. */
  total: number;
  /** Unfiltered proposal count for the phase — the "of N" pool, counted by the same query as `total`. */
  totalProposalCount: number;
  isFetchingNextPage: boolean;
  shouldShowTrigger: boolean;
  infiniteScrollRef: RefCallback<HTMLDivElement>;
};

export const useProposalsLoaderRenderProps = (
  allProposals: Proposal[],
  total: number,
  totalProposalCount: number,
  {
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  }: {
    fetchNextPage: () => unknown;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
  },
): ProposalsLoaderRenderProps => {
  const stableFetchNextPage = useCallback(() => {
    fetchNextPage();
  }, [fetchNextPage]);

  const { ref, shouldShowTrigger } = useInfiniteScroll<HTMLDivElement>(
    stableFetchNextPage,
    {
      hasNextPage,
      isFetchingNextPage,
      threshold: 0.1,
      rootMargin: '50px',
    },
  );

  return {
    allProposals,
    total,
    totalProposalCount,
    isFetchingNextPage,
    shouldShowTrigger,
    infiniteScrollRef: ref,
  };
};

export const CurrentPhaseProposalsLoader = ({
  queryParams,
  children,
}: {
  queryParams: ProposalQueryParams;
  children: (data: ProposalsLoaderRenderProps) => React.ReactNode;
}) => {
  const [paginatedData, query] =
    trpc.decision.listProposals.useSuspenseInfiniteQuery(queryParams, {
      getNextPageParam: nextCursor,
      staleTime: 30 * 1000,
      // Force a client-side fetch so the query registers its invalidation
      // channel via the client link. TODO: find a cleaner way to register.
      refetchOnMount: 'always',
    });

  // Unfiltered count for the "of N" denominator — same endpoint/visibility as
  // the list, so it matches `total` when no filter is active. Only `.total` is
  // used, so a single row is fetched.
  const [unfilteredData] = trpc.decision.listProposals.useSuspenseQuery(
    {
      processInstanceId: queryParams.processInstanceId,
      dir: queryParams.dir,
      limit: 1,
      phase: queryParams.phase,
    },
    { staleTime: 30 * 1000 },
  );

  const allProposals = useMemo(
    () => paginatedData.pages.flatMap((page) => page.items),
    [paginatedData.pages],
  );
  const total = paginatedData.pages[0]?.total ?? 0;

  return children(
    useProposalsLoaderRenderProps(
      allProposals,
      total,
      unfilteredData.total,
      query,
    ),
  );
};

const ResultsPhaseProposalsLoader = ({
  queryParams,
  children,
}: {
  queryParams: ProposalQueryParams;
  children: (data: ProposalsLoaderRenderProps) => React.ReactNode;
}) => {
  const [paginatedData, query] =
    trpc.decision.listAllProposals.useSuspenseInfiniteQuery(
      {
        processInstanceId: queryParams.processInstanceId,
        dir: queryParams.dir,
        limit: queryParams.limit,
        categoryIds: queryParams.categoryIds,
        search: queryParams.search,
        status: queryParams.status,
        submittedByProfileId: queryParams.submittedByProfileId,
        votedByProfileId: queryParams.votedByProfileId,
        likedByProfileId: queryParams.likedByProfileId,
      },
      {
        getNextPageParam: nextCursor,
        staleTime: 30 * 1000,
        refetchOnMount: 'always',
      },
    );

  // Unfiltered count for the "of N" denominator — same endpoint as the list so
  // it matches `total` when no filter is active. Only `.total` is used.
  const [unfilteredData] = trpc.decision.listAllProposals.useSuspenseQuery({
    processInstanceId: queryParams.processInstanceId,
    dir: queryParams.dir,
    limit: 1,
  });

  const allProposals = useMemo(
    () => paginatedData.pages.flatMap((page) => page.items),
    [paginatedData.pages],
  );
  const total = paginatedData.pages[0]?.total ?? 0;

  return children(
    useProposalsLoaderRenderProps(
      allProposals,
      total,
      unfilteredData.total,
      query,
    ),
  );
};

export const ProposalsList = (props: ProposalsListProps) => {
  const { phase } = props;
  const filters = useProposalFilters(props);
  const { queryParams } = filters;

  const renderContent = (data: ProposalsLoaderRenderProps) => (
    <ProposalsListContent {...props} {...data} filters={filters} />
  );

  // The provider sits above the loaders, so a refreshed list re-parenting its
  // cards can't close a merge, rejection or delete the admin is halfway
  // through.
  return (
    <ProposalCardDialogProvider>
      {phase === 'results' ? (
        <ResultsPhaseProposalsLoader queryParams={queryParams}>
          {renderContent}
        </ResultsPhaseProposalsLoader>
      ) : (
        <CurrentPhaseProposalsLoader queryParams={queryParams}>
          {renderContent}
        </CurrentPhaseProposalsLoader>
      )}
    </ProposalCardDialogProvider>
  );
};

// TODO: extract an export button (follow-up).
type ProposalsListContentProps = ProposalsListProps &
  ProposalsLoaderRenderProps & { filters: ProposalFilterState };

// fallow-ignore-next-line complexity
const ProposalsListContent = ({
  slug,
  instanceId,
  decisionSlug,
  permissions,
  currentPhase,
  proposalsHidden,
  header,
  pinOffset,
  phase,
  showFilterTabs = false,
  extraTab,
  canExportProcess = false,
  filters,
  allProposals,
  total,
  totalProposalCount,
  isFetchingNextPage,
  shouldShowTrigger,
  infiniteScrollRef,
}: ProposalsListContentProps) => {
  const {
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
  } = filters;
  const isInReviewPhase = !!currentPhase && isReviewPhase(currentPhase);
  const isInVotingPhase = !!currentPhase && isVotingPhase(currentPhase);
  const t = useTranslations();
  const posthog = usePostHog();

  // A reader's own pick only; the default tab a page lands on is not one.
  // Ballot-only: elsewhere the tabs are the long-standing browse filter.
  const changeFilterTab = useCallback(
    (next: ProposalFilter) => {
      setProposalFilter(next);
      if (isInVotingPhase && phase !== 'results') {
        posthog?.capture(
          'ballot_filter_tab_viewed',
          getDecisionCommonProperties({
            decisionInstanceId: instanceId,
            additionalProps: { filter: next },
          }),
        );
      }
    },
    [setProposalFilter, isInVotingPhase, phase, posthog, instanceId],
  );

  const listRef = useRef<HTMLDivElement>(null);

  // Filtering shrinks the list under the reader: partway down a long scroll, a
  // narrowing search clamps them to the tail of a handful of results, with the
  // infinite-scroll sentinel already on screen and fetching. Reset to the bar
  // once the new results land — `queryParams` changes per applied filter and
  // never per page, so it stands in for "the results just changed".
  useEffect(() => {
    const list = listRef.current;
    const scroller = getScrollParent(list);
    if (!list || !scroller) {
      return;
    }
    // Only once the bar has actually pinned, i.e. the list's top has passed the
    // pin line. Below it there's nothing to correct, and scrolling anyway would
    // drag the page down off the hero — which is what a load does, as the
    // profile resolves and moves `queryParams` before anyone has touched a
    // filter.
    const pinLine = scroller.getBoundingClientRect().top + (pinOffset ?? 0);
    if (list.getBoundingClientRect().top >= pinLine) {
      return;
    }
    // No `behavior`, so it lands instantly: there is nothing to read on the way
    // past, and the results have already changed by the time it starts.
    list.scrollIntoView({ block: 'start' });
  }, [queryParams, pinOffset]);

  const [instance] = trpc.decision.getInstance.useSuspenseQuery({ instanceId });
  const { currentStateId } = instance;
  if (!currentStateId) {
    throw new Error('ProposalsList: instance has no currentStateId');
  }
  const [[{ items: categories }, { formSchema }]] = trpc.useSuspenseQueries(
    (t) => [
      t.decision.getCategories({ processInstanceId: instanceId }),
      t.decision.getEffectiveProposalForm({
        processInstanceId: instanceId,
        phaseId: currentStateId,
      }),
    ],
  );

  // The phase capability, falling back to the voting-status endpoint.
  const isVotingEnabled =
    isInVotingPhase || !!voteStatus?.votingConfiguration?.allowDecisions;

  const isMobile = useIsMobile();

  // Browse offers every view; the map drops out when the process collects no
  // location, and the feed on a phone. It leads
  // with the map when the process has one — users came here to see places,
  // not titles.
  const {
    mapView,
    availableViews,
    effectiveView,
    hasMapView,
    handleViewChange,
  } = useProposalViewMode(formSchema?.schema, {
    defaultView: 'map',
    views: isMobile ? BROWSE_VIEWS_WITHOUT_FEED : PROPOSAL_VIEWS,
  });

  const selectedProposalIds =
    voteStatus?.voteSubmission?.selectedProposalIds || [];

  const canManageProposals = permissions?.admin ?? false;

  // CSV export is behind a flag for staged rollout. Defaulted rather than left
  // as `boolean | undefined` so the control stays hidden while flags load
  // instead of appearing and then vanishing.
  const exportEnabled = useFeatureFlag('export-feature') ?? false;
  const canExportProposals =
    (canManageProposals || canExportProcess) && exportEnabled;

  const { data: revisionRequestsData } =
    trpc.decision.listProposalsRevisionRequests.useQuery(
      { states: [ProposalReviewRequestState.REQUESTED] },
      { enabled: isInReviewPhase },
    );
  const revisionRequests = revisionRequestsData?.items;

  const proposalIdsWithRevisionRequest = useMemo(
    () => new Set<string>(revisionRequests?.map(({ proposal }) => proposal.id)),
    [revisionRequests],
  );

  // A review surface wraps this list in a decoration provider and needs the ids
  // the list has loaded; everywhere else there is no provider and this is inert.
  useReportProposalsForReviewDecoration(allProposals);

  const hrefFor = useCallback(
    (proposal: Proposal) =>
      proposalHref({
        profileId: proposal.profileId,
        decisionSlug,
        slug,
        instanceId,
      }),
    [decisionSlug, slug, instanceId],
  );

  // `useCallback` is load-bearing: the map view's list rows are memoized on
  // this function, so a fresh one every render would re-render the whole
  // column on each hover.
  const renderCard = useCallback(
    (proposal: Proposal, { className }: { className: string }) =>
      isVotingEnabled ? (
        <VotingProposalCard
          proposal={proposal}
          href={hrefFor(proposal)}
          className={className}
        />
      ) : (
        <ProposalBrowseCard
          proposal={proposal}
          instanceId={instanceId}
          slug={slug}
          decisionSlug={decisionSlug}
          permissions={permissions}
          hasRevisionRequest={proposalIdsWithRevisionRequest.has(proposal.id)}
          className={className}
        />
      ),
    [
      isVotingEnabled,
      hrefFor,
      instanceId,
      slug,
      decisionSlug,
      permissions,
      proposalIdsWithRevisionRequest,
    ],
  );

  const hideFilters = !!proposalsHidden && !canManageProposals;

  // The applied term, not the live field: it names the search the empty result
  // actually came from, which is the one the reader is owed an answer about.
  const emptyStateProps = {
    hasFilter: hasActiveFilter,
    searchQuery: queryParams.search,
    onClearFilters: canClearFilters ? clearFilters : undefined,
  };

  // The filter bar's whole state in one object: the URL-backed values and
  // setters from above, plus the pieces only resolvable here (the category list,
  // ballot status, the caller's profile).
  const controls: ProposalControls = {
    search,
    setSearch,
    isSearchPending: isSearchFetching,
    selectedCategories,
    setSelectedCategories,
    sortOrder,
    setSortOrder,
    // The term tab is itself the category scope: offering picks there would
    // read as narrowing it, while the query ignores them.
    categories: isCategoryPickHidden ? [] : categories,
  };

  const {
    dir: _dir,
    limit: _limit,
    phase: _phase,
    ...listFilter
  } = queryParams;

  // One sentinel definition for both views — map mode renders it inside the
  // list column (via listFooter), grid mode below the grid. Only the loading
  // skeleton differs.
  const renderScrollSentinel = (skeleton: React.ReactNode) =>
    shouldShowTrigger ? (
      <div
        ref={infiniteScrollRef}
        className="py-4"
        data-testid="proposals-infinite-scroll-sentinel"
      >
        {isFetchingNextPage ? skeleton : null}
      </div>
    ) : null;

  const cardColumnSentinel = renderScrollSentinel(<ProposalCardSkeleton />);
  const cardColumnFooter = isVotingEnabled ? (
    <>
      {cardColumnSentinel}
      <VotingBallotBarSpacer />
    </>
  ) : (
    cardColumnSentinel
  );

  // Empty + unfiltered falls through to the grid's empty state instead of a blank map.
  const isEmptyUnfiltered = allProposals.length === 0 && !hasActiveFilter;

  // One value the whole render branches on, so the view, its sentinel and its
  // empty state can't disagree about which one is showing.
  const browseView = isEmptyUnfiltered ? 'grid' : effectiveView;

  // The term holds nothing yet. A search or status pick on top of it keeps the
  // generic empty state, which names the search and offers to clear it.
  const isTermEmpty =
    !!appliedTerm &&
    allProposals.length === 0 &&
    !queryParams.search &&
    !queryParams.status &&
    !queryParams.notAdvanced &&
    !queryParams.likedByProfileId;

  // One renderer per view, so a view the toggle can offer always has something
  // to draw — adding to `PROPOSAL_VIEWS` fails to compile until it does.
  const browseViews: Record<ProposalView, ReactNode> = {
    map:
      phase === 'results' ? (
        // Results uses the phase-agnostic `listAllProposals` set; source pins
        // from that same loaded data so pins match the results list.
        <ProposalsMapView
          proposals={allProposals}
          pinProposals={allProposals}
          renderCard={renderCard}
          hrefFor={hrefFor}
          mapView={mapView}
          listFooter={cardColumnFooter}
          emptyState={<NoProposalsFound {...emptyStateProps} />}
        />
      ) : (
        // Local boundaries keep the pin query from suspending / erroring the
        // whole list subtree (filter bar + view toggle stay mounted).
        <APIErrorBoundary
          fallbacks={{
            default: () => (
              <div className="py-8 text-center text-sm">
                {t('decisions.proposals.mapLoadError')}
              </div>
            ),
          }}
        >
          <Suspense fallback={<ProposalListSkeletonGrid />}>
            <ProposalsMapWithLocations
              proposals={allProposals}
              renderCard={renderCard}
              hrefFor={hrefFor}
              mapView={mapView}
              // Pins come from a dedicated all-locations query (not the loaded
              // list pages) so the map isn't capped by the page size.
              locationFilter={listFilter}
              listFooter={cardColumnFooter}
              emptyState={<NoProposalsFound {...emptyStateProps} />}
            />
          </Suspense>
        </APIErrorBoundary>
      ),
    feed: (
      <ProposalsFeedView
        proposals={allProposals}
        renderCard={renderCard}
        listFooter={cardColumnFooter}
        emptyState={<NoProposalsFound {...emptyStateProps} />}
      />
    ),
    grid: (
      <ProposalsGrid
        proposals={allProposals}
        instanceId={instanceId}
        slug={slug}
        decisionSlug={decisionSlug}
        permissions={permissions}
        {...emptyStateProps}
        isVotingEnabled={isVotingEnabled}
        proposalsHidden={proposalsHidden}
        proposalIdsWithRevisionRequest={proposalIdsWithRevisionRequest}
        isFetchingNextPage={isFetchingNextPage}
      />
    ),
  };

  // Same terms as the select they replace.
  const showTabs = showFilterTabs && !hideFilters;

  // With a tab bar the select is the status axis; without one it is the only
  // control and keeps the combined filter.
  const leadingSelect: FilterBarSelectControl = tabsOwnAudience
    ? {
        items: statusItems,
        value: proposalStatus,
        onChange: (id) => {
          const selected = statusItems.find((item) => item.id === id);
          if (selected) {
            setStatusFilter(selected.id);
          }
        },
        label: t('decisions.review.filterByStatusLabel'),
      }
    : {
        items: availableFilters,
        value: proposalFilter,
        onChange: (id) => {
          const selected = availableFilters.find((item) => item.id === id);
          if (selected) {
            setProposalFilter(selected.id);
          }
        },
        label: t('decisions.proposals.filterProposalsLabel'),
      };

  const customHeader = header?.(total);

  const viewSwitch =
    availableViews.length > 1 ? (
      // Desktop-only: below `sm` the floating `MobileViewSwitch` takes its place.
      <div className="hidden sm:flex">
        <ProposalViewToggle
          value={effectiveView}
          views={availableViews}
          onChange={handleViewChange}
        />
      </div>
    ) : null;

  const mobileViewSwitch = hasMapView ? (
    <MobileViewSwitch view={effectiveView} onChange={handleViewChange} />
  ) : null;

  // Kept on an empty list too: "Not advanced" can hold what the list doesn't,
  // such as proposals earlier phases left behind.
  const renderBar = (tabs?: ReactNode) =>
    hideFilters ? (
      <StickyFilterBar pinOffset={pinOffset}>
        {customHeader ?? <MyProposalsHeader />}
        {/* Kept so a `?view=` link into this phase still has a way out. */}
        {viewSwitch ? <FilterBarEnd>{viewSwitch}</FilterBarEnd> : null}
      </StickyFilterBar>
    ) : (
      <ProposalsListToolbar
        pinOffset={pinOffset}
        tabs={tabs}
        header={
          customHeader ?? (
            <ProposalsListHeader
              count={total}
              total={totalProposalCount}
              term={appliedTerm?.label}
            />
          )
        }
        controls={controls}
        filterSelect={{
          ...leadingSelect,
          sectionLabel: tabsOwnAudience
            ? t('decisions.proposals.statusSectionLabel')
            : t('decisions.proposals.showSectionLabel'),
        }}
        activeFilterCount={activeFilterCount}
        // The counts follow the current-phase list; results reads another endpoint.
        countsFilter={phase === 'results' ? null : listFilter}
        // In the combined select an audience pick would skew the status counts.
        showStatusCounts={tabsOwnAudience}
        onClearFilters={clearSheetFilters}
        resultCount={total}
      >
        {canExportProposals && (
          <PhaseProposalsExportAction
            processInstanceId={queryParams.processInstanceId}
            phaseId={currentStateId}
            proposalCount={totalProposalCount}
            exportScope={canExportProcess ? 'process' : 'phase'}
          />
        )}
        {viewSwitch}
      </ProposalsListToolbar>
    );

  const browseContent =
    isTermEmpty && appliedTerm ? (
      <NoProposalsInTerm
        term={appliedTerm.label}
        onShowAll={() => changeFilterTab(ProposalFilter.ALL)}
      />
    ) : (
      browseViews[browseView]
    );

  const listViews = (
    <>
      {isVotingEnabled ? (
        <VotingBallotProvider
          instanceId={instanceId}
          permissions={permissions}
          votedProposalIds={selectedProposalIds}
          aboveBar={mobileViewSwitch}
        >
          {browseContent}
        </VotingBallotProvider>
      ) : (
        browseContent
      )}

      {/* Grid mode: the load-more skeletons render inside the masonry (see
          ProposalMasonry `loadingMore`), so the sentinel is just the trigger.
          Map and feed host their own sentinel inside their card column. */}
      {browseView === 'grid' && renderScrollSentinel(null)}

      {!isVotingEnabled && mobileViewSwitch}
    </>
  );

  return (
    <div
      ref={listRef}
      // Nothing visibly unmounts any more, so announce the stale window.
      aria-busy={isFilterFetching || undefined}
      // Clears the floating toggle the filter bar pins below, so a filter reset
      // doesn't park the bar underneath it.
      style={{ scrollMarginTop: pinOffset }}
      className={cn(
        'relative flex flex-col gap-6 pb-12',
        // On mobile the map view is edge-to-edge and flush to the bottom.
        browseView === 'map' && 'max-sm:pb-0',
      )}
    >
      {showTabs ? (
        <ProposalFilterTabs
          items={availableFilters}
          value={proposalFilter}
          onValueChange={changeFilterTab}
          extraTab={extraTab}
          renderBar={renderBar}
        >
          {listViews}
        </ProposalFilterTabs>
      ) : (
        <>
          {renderBar()}
          {listViews}
        </>
      )}
    </div>
  );
};
