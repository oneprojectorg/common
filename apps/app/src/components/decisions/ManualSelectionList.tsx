'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { trpc } from '@op/api/client';
import type {
  Proposal,
  ProposalAllocation,
  ResultNotificationMessages,
} from '@op/common/client';
import {
  getProcessBudget,
  getTemplateBudgetCurrency,
  templateCollectsBudget,
} from '@op/common/client';
import { Alert, AlertAction, AlertDescription } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { toast } from '@op/sense/Toast';
import { usePostHog } from 'posthog-js/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuLeaf, LuTriangleAlert } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { QUERY_PARAM as RESULTS_LIVE_PARAM } from './FinalPhaseSubmissionSuccessDialog';
import {
  ManualSelectionToolbar,
  type SelectionFilters,
} from './ManualSelectionToolbar';
import { ProposalCardDialogProvider } from './ProposalCardDialogContext';
import { RankedCountIntroDialog } from './RankedCountIntroDialog';
import { SelectableProposalsTable } from './SelectableProposalsTable';
import { SelectionCountStats } from './SelectionCountStats';
import { SelectionFooter } from './SelectionFooter';
import { ALL_CATEGORIES } from './proposalFilterQuery';
import { useManualAwardDraft } from './useManualAwardDraft';
import { useManualSelection, useSeedPipelinePicks } from './useManualSelection';
import { useProposalAwards } from './useProposalAwards';

interface ManualSelectionListProps {
  instanceId: string;
  decisionSlug: string;
  /**
   * `'finalPhase'` switches the confirm modal to the funded-results layout
   * (see Figma 2310-10152) and adds a vote column to the table. Defaults to
   * the standard advance-to-next-phase layout used for mid-process selection.
   */
  confirmVariant?: 'standard' | 'finalPhase';
  /** Px offset where the filter bar pins (clears the floating phase toggle). */
  pinOffset?: number;
}

export const ManualSelectionList = ({
  instanceId,
  decisionSlug,
  confirmVariant = 'standard',
  pinOffset,
}: ManualSelectionListProps) => {
  const t = useTranslations();
  const posthog = usePostHog();
  const router = useRouter();
  const pathname = usePathname();
  const isFinalPhase = confirmVariant === 'finalPhase';

  const [selectedCategory, setSelectedCategory] =
    useState<string>(ALL_CATEGORIES);
  // Unset, the server picks: the count's order when there is one, else votes.
  const [chosenSortOrder, setChosenSortOrder] =
    useState<SelectionFilters['sortOrder']>();

  const categoryId =
    selectedCategory === ALL_CATEGORIES ? undefined : selectedCategory;

  const [instance] = trpc.decision.getInstance.useSuspenseQuery({ instanceId });

  // The selection list is only mounted once a phase exists; throw if it
  // doesn't so localStorage doesn't bucket unrelated sessions under ''.
  if (!instance.currentStateId) {
    throw new Error('ManualSelectionList: instance has no currentStateId');
  }

  const phases = instance.instanceData?.phases ?? [];
  const currentPhaseIndex = phases.findIndex(
    (p) => p.phaseId === instance.currentStateId,
  );
  // Candidates come from the previous phase, so its form and merge targets apply.
  const previousPhaseId = phases[currentPhaseIndex - 1]?.phaseId;
  const formPhaseId = previousPhaseId ?? instance.currentStateId;

  const [[{ items: categories }, { formSchema }]] = trpc.useSuspenseQueries(
    (q) => [
      q.decision.getCategories({ processInstanceId: instanceId }),
      q.decision.getEffectiveProposalForm({
        processInstanceId: instanceId,
        phaseId: formPhaseId,
      }),
    ],
  );

  // Non-suspense + placeholderData so category/sort changes don't blank
  // the table while the server re-fetches.
  const candidatesQuery = trpc.decision.listSelectionCandidates.useQuery(
    { processInstanceId: instanceId, categoryId, sortOrder: chosenSortOrder },
    { placeholderData: (prev) => prev },
  );
  const candidates = candidatesQuery.data?.items;
  const totalCandidates = candidatesQuery.data?.totalCandidates ?? 0;
  const selectionCount = candidatesQuery.data?.selectionCount;
  const count = useMemo(
    () => new Map(selectionCount?.map((row) => [row.proposalId, row])),
    [selectionCount],
  );
  const hasCount = count.size > 0;
  // A budget pipeline can order by something other than ranked points; the
  // intro explains points, so it needs a count that has them.
  const isCountedByPoints =
    selectionCount?.some((row) => row.rankPoints != null) ?? false;
  const isCountedByBudget =
    selectionCount?.some((row) => row.cost !== undefined) ?? false;
  // Funding order goes when the count does; the server's answer stands in.
  const sortOrder =
    (chosenSortOrder === 'funding' && !hasCount
      ? undefined
      : chosenSortOrder) ??
    candidatesQuery.data?.sortOrder ??
    'votes';

  // Keyed by the inbound transition, so a revert and re-advance starts clean.
  const [selectedIds, setSelectedIds] = useManualSelection(
    instanceId,
    instance.currentStateId,
    instance.inboundTransitionId,
  );
  const awardDraft = useManualAwardDraft(
    instanceId,
    instance.currentStateId,
    instance.inboundTransitionId,
  );
  const [, setAwardDraft] = awardDraft;
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  const showBudget = templateCollectsBudget(formSchema?.schema);
  const processCurrency = getTemplateBudgetCurrency(formSchema?.schema);
  const awardsAmounts = isFinalPhase && showBudget;
  const processBudget = getProcessBudget({
    phases: instance.instanceData?.phases,
    currentPhaseId: instance.currentStateId,
  });

  // Resolve selected ids → proposals via a cache that accumulates across
  // refetches, so picks survive filter/sort changes that exclude them.
  const [proposalCache, setProposalCache] = useState<Record<string, Proposal>>(
    {},
  );
  useEffect(() => {
    if (!candidates) return;
    setProposalCache((prev) => {
      const next = { ...prev };
      for (const p of candidates) next[p.id] = p;
      return next;
    });
  }, [candidates]);

  // Unfiltered, the list is the whole pool, so a pick missing from it has left
  // (merged or deleted) and would make the submit fail.
  useEffect(() => {
    if (!candidates || categoryId || candidatesQuery.isFetching) return;
    const poolIds = new Set(candidates.map((p) => p.id));
    if (selectedIds.some((id) => !poolIds.has(id))) {
      setSelectedIds(selectedIds.filter((id) => poolIds.has(id)));
    }
  }, [
    candidates,
    categoryId,
    candidatesQuery.isFetching,
    selectedIds,
    setSelectedIds,
  ]);

  // The cache fills after an effect, so read candidates for the first render.
  const selectedProposals = useMemo(() => {
    const candidateById = new Map(
      candidates?.map((proposal) => [proposal.id, proposal]),
    );
    return selectedIds
      .map((id) => candidateById.get(id) ?? proposalCache[id])
      .filter((p): p is Proposal => Boolean(p));
  }, [selectedIds, proposalCache, candidates]);

  // The stored draft can hold ids the service rejects.
  const confirmIds = useMemo(
    () => selectedProposals.map((proposal) => proposal.id),
    [selectedProposals],
  );

  const listedIds = useMemo(
    () => new Set(candidates?.map((proposal) => proposal.id)),
    [candidates],
  );

  // Seeded from the settled unfiltered pool, unless the stored draft still
  // holds a pick from that pool. The pruning effect above runs in the same
  // commit, so the draft is tested against the pool rather than for emptiness.
  const hasSeededPipelinePicks = useSeedPipelinePicks({
    instanceId,
    phaseId: instance.currentStateId,
    visitId: instance.inboundTransitionId,
    pickIds:
      categoryId || candidatesQuery.isFetching
        ? undefined
        : candidatesQuery.data?.pipelinePickIds,
    keepDraft: selectedIds.some((id) => listedIds.has(id)),
    setSelectedIds,
  });

  const awardProposals = useMemo(
    () => [
      ...(candidates ?? []),
      ...selectedProposals.filter((proposal) => !listedIds.has(proposal.id)),
    ],
    [candidates, listedIds, selectedProposals],
  );
  const awards = useProposalAwards({
    proposals: awardProposals,
    selectedIds: confirmIds,
    isEnabled: awardsAmounts,
    processBudget,
    currency: processCurrency,
    draft: awardDraft,
  });

  const submitMutation = trpc.decision.submitManualSelection.useMutation({
    onSuccess: () => {
      // Channel-based invalidation flips selectionsAreConfirmed in the client
      // tRPC cache, which both the (client) DecisionHeader and DecisionStateRouter
      // observe via useSuspenseQuery — DecisionStateRouter then swaps to
      // ResultsPage. Add the resultsLive flag to the URL so the dialog mounted
      // on ResultsPage opens on this admin's machine only.
      setSelectedIds([]);
      setAwardDraft({});
      setIsConfirmOpen(false);
      if (isFinalPhase) {
        const params = new URLSearchParams(window.location.search);
        params.set(RESULTS_LIVE_PARAM, '1');
        router.replace(`${pathname}?${params.toString()}`);
      }
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });

  const handleConfirmDialogOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        posthog.capture(
          'manual_selection_dialog_opened',
          getSelectionDialogTrackingProps({
            instanceId,
            proposalCount: confirmIds.length,
          }),
        );
      } else if (submitMutation.status === 'idle') {
        // Only treat a close as a user-initiated dismiss when no submission
        // has run. Pending → in-flight close, success → already-submitted.
        posthog.capture(
          'manual_selection_dialog_dismissed',
          getSelectionDialogTrackingProps({
            instanceId,
            proposalCount: confirmIds.length,
          }),
        );
      }
      setIsConfirmOpen(open);
    },
    [instanceId, confirmIds.length, submitMutation.status, posthog],
  );

  const toolbarFilters = useMemo<SelectionFilters>(
    () => ({ selectedCategory, sortOrder }),
    [selectedCategory, sortOrder],
  );

  const handleToolbarChange = useCallback(
    (patch: Partial<SelectionFilters>) => {
      if (patch.selectedCategory !== undefined) {
        setSelectedCategory(patch.selectedCategory);
      }
      if (patch.sortOrder !== undefined) {
        setChosenSortOrder(patch.sortOrder);
      }
    },
    [],
  );

  // Stable, so the memoized table rows survive a keystroke in another row.
  const toggleProposal = useCallback(
    (proposalId: string) => {
      setSelectedIds((prev) =>
        prev.includes(proposalId)
          ? prev.filter((id) => id !== proposalId)
          : [...prev, proposalId],
      );
    },
    [setSelectedIds],
  );

  const handleConfirmSelection = useCallback(
    (
      resultNotifications?: ResultNotificationMessages,
      allocations?: ProposalAllocation[],
    ) => {
      posthog.capture(
        'manual_selection_dialog_confirmed',
        getSelectionDialogTrackingProps({
          instanceId,
          proposalCount: confirmIds.length,
        }),
      );
      submitMutation.mutate({
        processInstanceId: instanceId,
        proposalIds: confirmIds,
        resultNotifications,
        allocations,
      });
    },
    [instanceId, confirmIds, submitMutation, posthog],
  );

  if (candidatesQuery.isError) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LuTriangleAlert className="size-6" />
          </EmptyMedia>
          <EmptyTitle>{t('decisions.review.loadProposalsError')}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            size="sm"
            onClick={() => candidatesQuery.refetch()}
          >
            {t('Try again')}
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  if (!candidates) {
    return null;
  }

  const numSelected = confirmIds.length;
  const hiddenSelectedCount =
    awardsAmounts && categoryId
      ? confirmIds.filter((id) => !listedIds.has(id)).length
      : 0;
  const currentPhaseName = phases[currentPhaseIndex]?.name ?? '';

  const footer = (
    <SelectionFooter
      selectedProposals={selectedProposals}
      numSelected={numSelected}
      totalCandidates={totalCandidates}
      publishesResults={isFinalPhase}
      phaseName={currentPhaseName}
      collectsBudget={showBudget}
      isConfirmOpen={isConfirmOpen}
      onConfirmOpenChange={handleConfirmDialogOpenChange}
      onConfirm={handleConfirmSelection}
      isSubmitting={submitMutation.isPending}
      // Confirming before the pipeline's picks are ticked would drop them unseen.
      canOpen={hasSeededPipelinePicks}
      awards={awardsAmounts ? awards : undefined}
      processBudget={processBudget}
    />
  );

  // Full pool empty: no toolbar, but the admin can still confirm that
  // nothing advances. A narrowing category filter keeps the toolbar (below) so
  // the admin can loosen it.
  if (!categoryId && candidates.length === 0) {
    return (
      <div className="relative flex flex-col gap-6 pb-20">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LuLeaf className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{t('decisions.review.noProposalsToSelect')}</EmptyTitle>
            <EmptyDescription>
              {t('decisions.review.noEligibleProposalsHint')}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
        {footer}
      </div>
    );
  }

  return (
    <ProposalCardDialogProvider mergePhaseId={previousPhaseId}>
      <div className="relative flex flex-col gap-6 pb-20">
        {isCountedByPoints ? (
          <RankedCountIntroDialog instanceId={instanceId} />
        ) : null}
        {hasCount ? (
          <SelectionCountStats
            processInstanceId={instanceId}
            numSelected={numSelected}
            allocated={awardsAmounts ? awards.total : null}
            processBudget={processBudget}
          />
        ) : null}
        <ManualSelectionToolbar
          count={candidates.length}
          countOrder={getCountOrder({ hasCount, isCountedByBudget })}
          categories={categories}
          filters={toolbarFilters}
          onChange={handleToolbarChange}
          pinOffset={pinOffset}
        />

        {hiddenSelectedCount > 0 ? (
          <Alert variant="warning">
            <LuTriangleAlert aria-hidden />
            <AlertDescription>
              {t('decisions.review.hiddenSelectedWarning', {
                count: hiddenSelectedCount,
              })}
            </AlertDescription>
            <AlertAction>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedCategory(ALL_CATEGORIES)}
              >
                {t('decisions.review.showAllProposalsAction')}
              </Button>
            </AlertAction>
          </Alert>
        ) : null}

        {candidates.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <LuLeaf className="size-6" />
              </EmptyMedia>
              <EmptyTitle>
                {t('decisions.review.noProposalsMatchFilter')}
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <SelectableProposalsTable
            proposals={candidates}
            selectedIds={selectedIds}
            onToggle={toggleProposal}
            getProposalHref={(p) =>
              `/decisions/${decisionSlug}/proposal/${p.profileId}`
            }
            showVotes={isFinalPhase}
            count={count}
            isCountOrder={sortOrder === 'funding'}
            showBudget={showBudget}
            currency={processCurrency}
            canEditProposals={!isFinalPhase}
            awards={awardsAmounts ? awards : undefined}
          />
        )}

        {footer}
      </div>
    </ProposalCardDialogProvider>
  );
};

function getCountOrder({
  hasCount,
  isCountedByBudget,
}: {
  hasCount: boolean;
  isCountedByBudget: boolean;
}): 'funding' | 'ranked' | undefined {
  if (!hasCount) {
    return undefined;
  }
  return isCountedByBudget ? 'funding' : 'ranked';
}

function getSelectionDialogTrackingProps({
  instanceId,
  proposalCount,
}: {
  instanceId: string;
  proposalCount: number;
}) {
  return getDecisionCommonProperties({
    decisionInstanceId: instanceId,
    additionalProps: {
      process_instance_id: instanceId,
      proposal_count: proposalCount,
    },
  });
}
