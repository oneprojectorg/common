'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import {
  MERGE_NOTE_MAX_LENGTH,
  PAGE_LIMIT,
  type Proposal,
  nextCursor,
} from '@op/common/client';
import { useDebounce, useInfiniteScroll } from '@op/hooks';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@op/sense/Combobox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@op/sense/Empty';
import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import { InputGroupAddon } from '@op/sense/InputGroup';
import { ProposalCard } from '@op/sense/ProposalCard';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { Separator } from '@op/sense/Separator';
import { Skeleton } from '@op/sense/Skeleton';
import { Spinner } from '@op/sense/Spinner';
import { Textarea } from '@op/sense/Textarea';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import {
  type ReactNode,
  Suspense,
  useCallback,
  useId,
  useMemo,
  useState,
} from 'react';
import { LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useAuthorName } from '@/components/decisions/useAuthorName';

import { useProposalCardData } from './ProposalCard/ProposalCardView';
import {
  type MergeCandidate,
  getMergeCandidates,
  getProposalDisplayTitle,
} from './proposals/merge';

// Stable identity: Base UI re-renders every option when this changes.
const getMergeCandidateLabel = (candidate: MergeCandidate) => candidate.title;

/** Figma sets the interpolated titles in Roboto Medium, never italic. */
const source = (chunks: ReactNode) => (
  <span className="font-strong">{chunks}</span>
);

/** One dialog swaps between the two, so the backdrop doesn't flash. */
type MergeStep = 'select' | 'confirm';

/**
 * Merging records an edge: no content moves and no status changes, but
 * `proposal` drops out of every listing, the voting pool, and review.
 */
export function MergeProposalDialog({
  proposal,
  phaseId,
  open,
  onOpenChange,
}: {
  /** The proposal being merged away. */
  proposal: Proposal;
  /** Phase to pick the target from. Defaults to the current phase. */
  phaseId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const [step, setStep] = useState<MergeStep>('select');
  const [target, setTarget] = useState<MergeCandidate | null>(null);
  const [note, setNote] = useState('');
  // No invalidation needed: the endpoint registers the affected proposal channels.
  const mergeMutation = trpc.decision.mergeProposals.useMutation({
    onError: (error) => {
      toast.error(error.message || t('decisions.proposals.mergeError'));
    },
  });

  const sourceTitle = getProposalDisplayTitle(
    proposal,
    t('decisions.proposals.untitledProposal'),
  );

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      // The content unmounts, so state would otherwise survive into the next open.
      setStep('select');
      setTarget(null);
      setNote('');
    }
    onOpenChange(nextOpen);
  };

  const handleConfirm = async () => {
    if (!target) {
      return;
    }

    try {
      await mergeMutation.mutateAsync(
        {
          sourceProposalId: proposal.id,
          targetProposalId: target.id,
          note,
        },
        {
          // Per-call so the toast can name both ends; the input carries only ids.
          onSuccess: () =>
            toast.success(
              t('decisions.proposals.mergeSuccess', {
                source: sourceTitle,
                target: target.title,
              }),
            ),
        },
      );
      handleOpenChange(false);
    } catch (error) {
      // Already toasted by `onError`; staying put keeps the selection for a retry.
      logger.error('Failed to merge proposal', {
        error,
        context: 'MergeProposalDialog',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-144">
        <DialogHeader>
          <DialogTitle>
            {step === 'select'
              ? t('decisions.proposals.mergeProposalTitle')
              : t('decisions.proposals.confirmMergeAction')}
          </DialogTitle>
        </DialogHeader>

        {step === 'select' ? (
          <SelectMergeTargetStep
            proposal={proposal}
            phaseId={phaseId}
            sourceTitle={sourceTitle}
            target={target}
            onSelect={setTarget}
            onContinue={() => setStep('confirm')}
          />
        ) : (
          <ConfirmMergeStep
            sourceTitle={sourceTitle}
            targetTitle={target?.title ?? ''}
            authorName={formatAuthorName(proposal.submittedBy) ?? undefined}
            note={note}
            onNoteChange={setNote}
            isMerging={mergeMutation.isPending}
            onBack={() => setStep('select')}
            onConfirm={handleConfirm}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SelectMergeTargetStep({
  proposal,
  phaseId,
  sourceTitle,
  target,
  onSelect,
  onContinue,
}: {
  proposal: Proposal;
  phaseId?: string;
  sourceTitle: string;
  target: MergeCandidate | null;
  onSelect: (candidate: MergeCandidate | null) => void;
  onContinue: () => void;
}) {
  const t = useTranslations();
  // Figma hides the search field's own label, so the heading names it instead.
  const mergeIntoHeadingId = useId();
  // State rather than a ref: the list below reads this as its observer root, so
  // it has to re-render once the element is attached.
  const [candidateScrollRoot, setCandidateScrollRoot] =
    useState<HTMLDivElement | null>(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-0">
      {/* The candidate list owns the space down to the footer, so only the
          picked state — which has no list — pads its own bottom. */}
      <div
        className={cn(
          'flex flex-1 flex-col gap-8 overflow-x-hidden overflow-y-auto px-6 pt-8',
          target && 'pb-10',
        )}
      >
        {/* Figma renders this at body colour, not the muted default. */}
        <DialogDescription className="text-foreground">
          {t.rich('decisions.proposals.mergeTargetHint', {
            name: sourceTitle,
            source,
          })}
        </DialogDescription>

        <section className="flex flex-col gap-4">
          <h3 className="font-serif text-label">
            {t('decisions.proposals.mergingFromLabel')}
          </h3>
          <MergeProposalSummaryCard proposal={proposal} className="bg-muted" />
        </section>

        {/* One heading over both pickers, per Figma: the field and the
            suggestions are two ways of answering "merge into what?". */}
        <section className="flex min-h-0 flex-1 flex-col gap-4">
          <h3 id={mergeIntoHeadingId} className="font-serif text-label">
            {t('decisions.proposals.mergeIntoLabel')}
          </h3>

          {target ? (
            <>
              <MergeProposalSummaryCard
                proposal={target.proposal}
                showDescription
              />
              {/* `px-0` starts the link on the content padding, per Figma. */}
              <Button
                variant="link"
                className="self-start px-0"
                onClick={() => onSelect(null)}
              >
                {t('decisions.proposals.mergeSelectDifferent')}
              </Button>
            </>
          ) : (
            <>
              <MergeTargetSearchField
                labelledBy={mergeIntoHeadingId}
                proposal={proposal}
                phaseId={phaseId}
                onSelect={onSelect}
              />

              {/* Only the candidates scroll; the blurb, the source card and the
                  field stay put. `min-h-40` is the floor that keeps a short
                  viewport from squeezing this to nothing — past it the body
                  scrolls again rather than hiding the list. `overflow-x-hidden`
                  is not belt-and-braces: `overflow-y` alone computes the other
                  axis to `auto`, so a vertical scrollbar narrowing the content
                  box is enough to raise a horizontal one. Every card here is
                  width-constrained, so the axis has nothing to reach and should
                  never scroll. */}
              <div
                ref={setCandidateScrollRoot}
                className="flex min-h-40 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto"
              >
                {/* Scoped boundary: a failed list must leave the dialog usable. */}
                <APIErrorBoundary
                  fallbacks={{
                    default: () => (
                      <p className="text-destructive" role="alert">
                        {t('decisions.proposals.mergeCandidatesLoadError')}
                      </p>
                    ),
                  }}
                >
                  <Suspense fallback={<MergeCandidateListSkeleton />}>
                    <MergeCandidateListSuspense
                      proposal={proposal}
                      phaseId={phaseId}
                      scrollRoot={candidateScrollRoot}
                      onSelect={onSelect}
                    />
                  </Suspense>
                </APIErrorBoundary>
              </div>
            </>
          )}
        </section>
      </div>

      <DialogFooter>
        <Button
          className="w-full sm:w-auto"
          onClick={onContinue}
          disabled={!target}
        >
          {t('Continue')}
        </Button>
      </DialogFooter>
    </div>
  );
}

/**
 * Figma also lists engagement transfer, follower notification, and activity-log
 * entries. `mergeProposals` does none of those, so they aren't claimed here.
 */
function ConfirmMergeStep({
  sourceTitle,
  targetTitle,
  authorName,
  note,
  onNoteChange,
  isMerging,
  onBack,
  onConfirm,
}: {
  sourceTitle: string;
  targetTitle: string;
  /** Named in the note's label. Absent when the author is anonymous. */
  authorName?: string;
  note: string;
  onNoteChange: (note: string) => void;
  isMerging: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-0">
      <div className="flex flex-1 flex-col gap-8 overflow-x-hidden overflow-y-auto px-6 pt-8 pb-10">
        {/* Figma renders this at body colour, not the muted default. */}
        <DialogDescription className="text-foreground">
          {t.rich('decisions.proposals.mergeSummary', {
            name: sourceTitle,
            target: targetTitle,
            source,
          })}
        </DialogDescription>

        <div className="flex flex-col gap-2">
          <p>{t('decisions.proposals.mergeOutcomeHeading')}</p>
          <ul className="list-disc space-y-2 ps-5">
            <li>
              {t.rich('decisions.proposals.mergeRemovalNotice', {
                name: sourceTitle,
                source,
              })}
            </li>
          </ul>
        </div>

        <Separator />

        <Field>
          <FieldLabel htmlFor="merge-note">
            {authorName
              ? t('decisions.proposals.mergeNoteForAuthorLabel', {
                  name: authorName,
                })
              : t('decisions.proposals.mergeNoteLabel')}
          </FieldLabel>
          <Textarea
            id="merge-note"
            value={note}
            maxLength={MERGE_NOTE_MAX_LENGTH}
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder={t('decisions.proposals.mergeNoteHint')}
            className="min-h-24"
          />
          <FieldDescription>
            {t('decisions.proposals.characterCount', {
              count: note.length,
              max: MERGE_NOTE_MAX_LENGTH,
            })}
          </FieldDescription>
        </Field>
      </div>

      <DialogFooter>
        <Button
          variant="outline"
          className="w-full sm:w-auto"
          onClick={onBack}
          disabled={isMerging}
        >
          {t('Cancel')}
        </Button>
        <Button
          className="w-full sm:w-auto"
          onClick={onConfirm}
          loading={isMerging}
        >
          {t('decisions.proposals.confirmMergeAction')}
        </Button>
      </DialogFooter>
    </div>
  );
}

/**
 * Not a suspense query: suspending on a keystroke would blank the whole step.
 * That also keeps failures away from any error boundary, hence the in-popover
 * error line.
 */
function MergeTargetSearchField({
  labelledBy,
  proposal,
  phaseId,
  onSelect,
}: {
  /** Id of the "Merge into" heading — Figma shows no label on the field. */
  labelledBy: string;
  proposal: Proposal;
  phaseId?: string;
  onSelect: (candidate: MergeCandidate | null) => void;
}) {
  const t = useTranslations();
  // Mirrors Base UI's popup state: a closed field doesn't search, and Escape
  // needs to know whether the list is open.
  const [isOpen, setIsOpen] = useState(false);
  // Local because a pick unmounts this field, which is also what discards the
  // rejected query when the user comes back from one.
  const [searchTerm, setSearchTerm] = useState('');
  const { results, hasQuery, isSearching, isError } = useMergeCandidateSearch({
    proposal,
    phaseId,
    searchQuery: searchTerm.trim(),
    isOpen,
  });

  return (
    <Combobox
      items={results}
      // Always empty: a pick replaces this field with the picked card.
      value={null}
      open={isOpen}
      onOpenChange={setIsOpen}
      // The server already filtered; a local pass would drop matches whose
      // title differs from the term the server matched on.
      filter={null}
      inputValue={searchTerm}
      onInputValueChange={(value) => setSearchTerm(value)}
      itemToStringLabel={getMergeCandidateLabel}
      onValueChange={onSelect}
    >
      <ComboboxInput
        aria-labelledby={labelledBy}
        placeholder={t('decisions.proposals.searchProposalsLabel')}
        showTrigger={false}
        onKeyDown={(event) => {
          // With the list closed Base UI reads Escape as "clear the field" and
          // swallows the event, so the dialog never sees it. Its open-list
          // handling is correct, so only step in once the list is gone.
          if (event.key === 'Escape' && !isOpen) {
            event.preventBaseUIHandler();
          }
        }}
      >
        <InputGroupAddon align="inline-start">
          {/* Decorative: `ComboboxEmpty` announces "Searching…" already. */}
          {isSearching ? (
            <Spinner aria-hidden className="size-4 text-muted-foreground" />
          ) : (
            <LuSearch aria-hidden className="size-4" />
          )}
        </InputGroupAddon>
      </ComboboxInput>
      {/* Never conditionally rendered: unmounting this strands Base UI's close
          lifecycle and the popup reappears, inert, over the dialog. */}
      <ComboboxContent>
        <MergeSearchEmptyState
          hasQuery={hasQuery}
          isError={isError}
          isSearching={isSearching}
        />
        <ComboboxList>
          {(candidate: MergeCandidate) => (
            <ComboboxItem key={candidate.id} value={candidate}>
              <MergeSearchResult candidate={candidate} />
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/** Only runs while the list is open: a field showing the pick isn't a query. */
function useMergeCandidateSearch({
  proposal,
  phaseId,
  searchQuery,
  isOpen,
}: {
  proposal: Proposal;
  phaseId?: string;
  /** Trimmed. Empty means the field is not asking anything. */
  searchQuery: string;
  isOpen: boolean;
}) {
  const t = useTranslations();
  const [debouncedSearchQuery] = useDebounce(searchQuery, 200);
  const hasQuery = searchQuery.length > 0;

  const query = trpc.decision.listProposals.useQuery(
    {
      processInstanceId: proposal.processInstanceId,
      phaseId,
      dir: 'desc',
      // Same tier as the list picker below, so a search can reach whatever
      // the list can.
      limit: PAGE_LIMIT.lg,
      // Server-side, so a match outside the suggestions below is still found.
      search: debouncedSearchQuery,
    },
    {
      enabled: isOpen && debouncedSearchQuery.length > 0,
      // Hold the previous results while the next query runs, so the popover
      // doesn't empty and re-fill between keystrokes.
      placeholderData: (previous) => previous,
      staleTime: 30 * 1000,
    },
  );

  const untitledLabel = t('decisions.proposals.untitledProposal');
  const matchingProposals = query.data?.items;
  const results = useMemo(
    () =>
      // `placeholderData` outlives both a cleared field and a failed refetch,
      // so drop it in either case — otherwise the popup answers this query with
      // the last one's rows, and a non-empty list keeps Base UI from ever
      // rendering `ComboboxEmpty`, where the error message lives.
      hasQuery && !query.isError
        ? getMergeCandidates({
            proposals: matchingProposals ?? [],
            sourceProposalId: proposal.id,
            untitledLabel,
          })
        : [],
    [hasQuery, query.isError, matchingProposals, proposal.id, untitledLabel],
  );

  return {
    results,
    hasQuery,
    isError: query.isError,
    // Anything short of settled counts as searching: until then the rows on
    // screen are the previous term's. `isPaused` covers going offline, which
    // react-query parks rather than reporting as fetching.
    isSearching:
      isOpen &&
      hasQuery &&
      (query.isFetching ||
        query.isPaused ||
        searchQuery !== debouncedSearchQuery),
  };
}

/** Base UI renders this only while the list is empty, so all states share it. */
function MergeSearchEmptyState({
  hasQuery,
  isError,
  isSearching,
}: {
  hasQuery: boolean;
  isError: boolean;
  isSearching: boolean;
}) {
  const t = useTranslations();

  let message = t('decisions.proposals.mergeNoSearchMatches');
  if (!hasQuery) {
    message = t('decisions.proposals.searchProposalsPlaceholder');
  } else if (isError) {
    message = t('decisions.proposals.proposalSearchError');
  } else if (isSearching) {
    message = t('decisions.proposals.searchingProgress');
  }

  return <ComboboxEmpty>{message}</ComboboxEmpty>;
}

function MergeSearchResult({ candidate }: { candidate: MergeCandidate }) {
  const { description } = useProposalCardData({
    proposal: candidate.proposal,
  });

  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate" dir="auto">
        {candidate.title}
      </span>
      {description ? (
        <span className="truncate text-sm text-muted-foreground" dir="auto">
          {description}
        </span>
      ) : null}
    </div>
  );
}

/** Reads `listProposals`, so this can't offer what the browse list would hide. */
function MergeCandidateListSuspense({
  proposal,
  phaseId,
  scrollRoot,
  onSelect,
}: {
  proposal: Proposal;
  phaseId?: string;
  /** The list's own scroll container — see the `root` note on the sentinel. */
  scrollRoot: Element | null;
  onSelect: (candidate: MergeCandidate) => void;
}) {
  const t = useTranslations();

  const [paginatedData, query] =
    trpc.decision.listProposals.useSuspenseInfiniteQuery(
      {
        processInstanceId: proposal.processInstanceId,
        phaseId,
        dir: 'desc',
        limit: PAGE_LIMIT.lg,
      },
      {
        getNextPageParam: nextCursor,
        staleTime: 30 * 1000,
      },
    );

  const untitledLabel = t('decisions.proposals.untitledProposal');
  const candidates = useMemo(
    () =>
      getMergeCandidates({
        proposals: paginatedData.pages.flatMap((page) => page.items),
        sourceProposalId: proposal.id,
        untitledLabel,
      }),
    [paginatedData.pages, proposal.id, untitledLabel],
  );

  const { fetchNextPage } = query;
  const loadNextPage = useCallback(() => {
    fetchNextPage();
  }, [fetchNextPage]);
  const { ref: infiniteScrollRef, shouldShowTrigger } =
    useInfiniteScroll<HTMLDivElement>(loadNextPage, {
      hasNextPage: query.hasNextPage,
      isFetchingNextPage: query.isFetchingNextPage,
      // Measured against the list's own scroller, not the viewport: a viewport
      // root is clipped by this container, which leaves `rootMargin` no room to
      // work and only fetches once the user is already at the very bottom.
      root: scrollRoot,
    });

  return (
    <>
      {candidates.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              {t('decisions.proposals.mergeNoCandidates')}
            </EmptyTitle>
            <EmptyDescription>
              {t('decisions.proposals.mergeSameDecisionHint')}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <RadioGroup
          // Never holds a value: picking swaps this list out for the picked card.
          value={null}
          onValueChange={(value) => {
            const candidate = candidates.find((item) => item.id === value);
            if (candidate) {
              onSelect(candidate);
            }
          }}
          aria-label={t('decisions.proposals.mergeTargetLabel')}
          className="gap-4"
        >
          {candidates.map((candidate) => (
            <Field key={candidate.id} className="w-full">
              {/* No radio dot in Figma: the card is the label, the hidden radio
                  keeps the keyboard semantics. */}
              <RadioGroupItem
                id={`merge-target-${candidate.id}`}
                value={candidate.id}
                className="sr-only"
              />
              <FieldLabel
                htmlFor={`merge-target-${candidate.id}`}
                className="w-full font-normal"
              >
                <MergeProposalSummaryCard
                  proposal={candidate.proposal}
                  showDescription
                />
              </FieldLabel>
            </Field>
          ))}
        </RadioGroup>
      )}

      {/* The sentinel's padding is load-bearing: a zero-height target can never
          satisfy the hook's intersection threshold. */}
      {shouldShowTrigger ? (
        <div ref={infiniteScrollRef} className="py-2">
          {query.isFetchingNextPage ? (
            <Skeleton className="h-40 w-full" aria-hidden />
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function MergeProposalSummaryCard({
  proposal,
  showDescription = false,
  className,
}: {
  proposal: Proposal;
  showDescription?: boolean;
  className?: string;
}) {
  const { titleText, budgetText, displayCategories, authors, description } =
    useProposalCardData({ proposal });

  return (
    <ProposalCard
      title={titleText}
      budget={budgetText}
      tags={displayCategories}
      // Without `href`: an anchor inside the label would compete for the click.
      authors={authors?.map(({ name, avatarSrc, avatarSrcSet }) => ({
        name,
        avatarSrc,
        avatarSrcSet,
      }))}
      description={showDescription ? description : undefined}
      className={cn('w-full', className)}
    />
  );
}

function MergeCandidateListSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
