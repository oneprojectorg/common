'use client';

import { formatDate } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';
import {
  PAGE_LIMIT,
  type Proposal,
  SEARCH_MAX_LENGTH,
  nextCursor,
} from '@op/common/client';
import { useDebounce, useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Checkbox } from '@op/sense/Checkbox';
import {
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
import { Spinner } from '@op/sense/Spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import {
  type ReactNode,
  useCallback,
  useDeferredValue,
  useId,
  useState,
} from 'react';

import { useTranslations } from '@/lib/i18n';

import { SearchField } from '@/components/SearchField';
import { useAuthorName } from '@/components/decisions/useAuthorName';

import { CategoryFilterSelect } from './CategoryFilterSelect';
import { focusIfFocusWasLost } from './ExportProposalsDialog';
import { ALL_CATEGORIES } from './proposalFilterQuery';
import type { ProposalExportAllScope } from './proposals/proposalExportScope';
import { resolvePresentationFields } from './selection/proposalPresentation';
import { SEARCH_DEBOUNCE_MS } from './useSearchParam';

interface ExportProposalsPickStepSuspenseProps {
  processInstanceId: string;
  /** `process` lists the "All proposals" set, `phase` the current phase. */
  exportScope: ProposalExportAllScope;
  /** Proposals in the exported set with no filter. */
  proposalCount: number;
  pickedIds: ReadonlySet<string>;
  onPickedIdsChange: (pickedIds: ReadonlySet<string>) => void;
  disabled: boolean;
  hasPickError: boolean;
  onFilterChange: () => void;
  onBack: () => void;
  primaryAction: ReactNode;
}

interface PickListFilterInput {
  processInstanceId: string;
  categoryId: string | undefined;
  search: string | undefined;
}

interface PickListProps {
  titleId: string;
  /** The search and category controls. */
  filters: ReactNode;
  pickedIds: ReadonlySet<string>;
  onPickedIdsChange: (pickedIds: ReadonlySet<string>) => void;
  disabled: boolean;
}

interface PickListSourceProps extends PickListProps {
  filterInput: PickListFilterInput;
}

type ShownPickState = 'all' | 'some' | 'none';

const COLUMN_COUNT = 4;

const PICK_LIST_QUERY_OPTIONS = {
  getNextPageParam: nextCursor,
  staleTime: 30 * 1000,
};

export const ExportProposalsPickStepSuspense = ({
  processInstanceId,
  exportScope,
  proposalCount,
  pickedIds,
  onPickedIdsChange,
  disabled,
  hasPickError,
  onFilterChange,
  onBack,
  primaryAction,
}: ExportProposalsPickStepSuspenseProps) => {
  const t = useTranslations();
  const titleId = `${useId()}-title`;
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebounce(search.trim(), SEARCH_DEBOUNCE_MS);
  const appliedSearch = useDeferredValue(debouncedSearch);
  const [categoryId, setCategoryId] = useState(ALL_CATEGORIES);
  const appliedCategoryId = useDeferredValue(categoryId);

  // Starts the categories read in parallel with the list.
  trpc.decision.getCategories.usePrefetchQuery({ processInstanceId });

  const handleSearchChange = (nextSearch: string) => {
    setSearch(nextSearch);
    onFilterChange();
  };

  const handleCategoryChange = (nextCategoryId: string) => {
    setCategoryId(nextCategoryId);
    onFilterChange();
  };

  const listProps: PickListSourceProps = {
    filterInput: {
      processInstanceId,
      categoryId:
        appliedCategoryId === ALL_CATEGORIES ? undefined : appliedCategoryId,
      search: appliedSearch || undefined,
    },
    titleId,
    filters: (
      <>
        <SearchField
          value={search}
          onChange={handleSearchChange}
          isPending={appliedSearch !== debouncedSearch}
          label={t('decisions.proposals.exportPickSearchLabel')}
          maxLength={SEARCH_MAX_LENGTH}
        />
        <PickCategoryFilter
          processInstanceId={processInstanceId}
          categoryId={categoryId}
          onCategoryChange={handleCategoryChange}
        />
      </>
    ),
    pickedIds,
    onPickedIdsChange,
    disabled,
  };

  return (
    <>
      <DialogHeader className="gap-1 border-b-0 p-0 pe-9">
        <DialogTitle
          id={titleId}
          ref={focusIfFocusWasLost}
          tabIndex={-1}
          className="outline-none"
        >
          {t('decisions.proposals.exportPickTitle')}
        </DialogTitle>
        <DialogDescription>
          {t('decisions.proposals.exportPickDescription')}
        </DialogDescription>
      </DialogHeader>
      {exportScope === 'process' ? (
        <ProcessPickList {...listProps} />
      ) : (
        <PhasePickList {...listProps} />
      )}
      <DialogFooter className="bg-popover px-0 pt-4 pb-0">
        <div className="flex items-center gap-2 sm:me-auto">
          <p
            aria-live="polite"
            className={cn(
              'text-base tabular-nums',
              hasPickError ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {hasPickError
              ? t('decisions.proposals.exportPickRequiredError')
              : t('decisions.proposals.exportPickSelectedCount', {
                  picked: pickedIds.size,
                  total: proposalCount,
                })}
          </p>
          {pickedIds.size > 0 ? (
            <Button
              variant="link"
              size="inline"
              disabled={disabled}
              onClick={() => onPickedIdsChange(new Set())}
            >
              {t('Clear')}
            </Button>
          ) : null}
        </div>
        <Button variant="ghost" onClick={onBack}>
          {t('Back')}
        </Button>
        {primaryAction}
      </DialogFooter>
    </>
  );
};

/** The submitted proposals of the current phase. */
const PhasePickList = ({ filterInput, ...listProps }: PickListSourceProps) => {
  const [paginatedData, query] =
    trpc.decision.listProposals.useSuspenseInfiniteQuery(
      {
        ...filterInput,
        status: ProposalStatus.SUBMITTED,
        dir: 'desc',
        limit: PAGE_LIMIT.max,
      },
      PICK_LIST_QUERY_OPTIONS,
    );

  return <PickList {...listProps} pages={paginatedData.pages} paging={query} />;
};

/** The "All proposals" tab's set. */
const ProcessPickList = ({
  filterInput,
  ...listProps
}: PickListSourceProps) => {
  const [paginatedData, query] =
    trpc.decision.listAllProposals.useSuspenseInfiniteQuery(
      { ...filterInput, dir: 'desc', limit: PAGE_LIMIT.max },
      PICK_LIST_QUERY_OPTIONS,
    );

  return <PickList {...listProps} pages={paginatedData.pages} paging={query} />;
};

const PickList = ({
  titleId,
  filters,
  pickedIds,
  onPickedIdsChange,
  disabled,
  pages,
  paging,
}: PickListProps & {
  pages: ReadonlyArray<{ items: Proposal[]; total: number }>;
  paging: {
    fetchNextPage: () => unknown;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
  };
}) => {
  const t = useTranslations();
  const { fetchNextPage } = paging;
  const loadNextPage = useCallback(() => {
    fetchNextPage();
  }, [fetchNextPage]);
  const { ref: infiniteScrollRef, shouldShowTrigger } =
    useInfiniteScroll<HTMLTableRowElement>(loadNextPage, {
      hasNextPage: paging.hasNextPage,
      isFetchingNextPage: paging.isFetchingNextPage,
    });

  const proposals = pages.flatMap((page) => page.items);
  const matchCount = pages[0]?.total ?? 0;
  const shownIds = proposals.map((proposal) => proposal.id);
  const shownPickState = getShownPickState({ shownIds, pickedIds });

  const handleProposalToggle = (id: string) => {
    onPickedIdsChange(togglePicked({ id, pickedIds }));
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p
          aria-live="polite"
          className="me-auto text-base text-muted-foreground tabular-nums"
        >
          {t('decisions.proposals.exportPickMatchCount', {
            count: matchCount,
          })}
        </p>
        {filters}
      </div>
      <Table
        aria-labelledby={titleId}
        className="table-fixed"
        containerClassName="h-96 min-h-0 shrink overflow-y-auto"
      >
        <TableHeader className="sticky top-0 z-10 bg-popover">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-10">
              <Checkbox
                checked={shownPickState === 'all'}
                indeterminate={shownPickState === 'some'}
                disabled={disabled || shownIds.length === 0}
                aria-label={t(
                  'decisions.proposals.exportPickSelectAllShownLabel',
                )}
                onCheckedChange={(checked) =>
                  onPickedIdsChange(
                    setShownPicked({ shownIds, pickedIds, isPicked: checked }),
                  )
                }
              />
            </TableHead>
            <TableHead>{t('decisions.proposals.proposalLabel')}</TableHead>
            <TableHead className="w-28 text-end">{t('Amount')}</TableHead>
            <TableHead className="w-32 text-end">
              {t('decisions.proposals.exportPickSubmittedLabel')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {proposals.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={COLUMN_COUNT} className="whitespace-normal">
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>
                      {t('decisions.proposals.exportPickNoMatchTitle')}
                    </EmptyTitle>
                    <EmptyDescription>
                      {t('decisions.proposals.exportPickNoMatchDescription')}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              </TableCell>
            </TableRow>
          ) : (
            proposals.map((proposal) => (
              <PickProposalRow
                key={proposal.id}
                proposal={proposal}
                isPicked={pickedIds.has(proposal.id)}
                disabled={disabled}
                onToggle={handleProposalToggle}
              />
            ))
          )}
          {shouldShowTrigger ? (
            <TableRow ref={infiniteScrollRef} className="hover:bg-transparent">
              <TableCell colSpan={COLUMN_COUNT}>
                <Spinner
                  aria-hidden
                  className="mx-auto text-muted-foreground"
                />
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </>
  );
};

const PickCategoryFilter = ({
  processInstanceId,
  categoryId,
  onCategoryChange,
}: {
  processInstanceId: string;
  categoryId: string;
  onCategoryChange: (categoryId: string) => void;
}) => {
  const [{ items: categories }] = trpc.decision.getCategories.useSuspenseQuery({
    processInstanceId,
  });

  return (
    <CategoryFilterSelect
      categories={categories}
      selectedCategory={categoryId}
      onSelectCategory={onCategoryChange}
    />
  );
};

const PickProposalRow = ({
  proposal,
  isPicked,
  disabled,
  onToggle,
}: {
  proposal: Proposal;
  isPicked: boolean;
  disabled: boolean;
  onToggle: (id: string) => void;
}) => {
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const locale = useLocale();
  const fields = resolvePresentationFields({
    proposal,
    formatAuthorName,
    defaultTitle: t('decisions.proposals.untitledProposal'),
  });
  const description = new Intl.ListFormat(locale, {
    type: 'unit',
    style: 'short',
  }).format(
    [fields.submitterName, ...fields.categories].flatMap((part) =>
      part ? [part] : [],
    ),
  );

  return (
    <TableRow
      className={cn(
        !disabled && 'cursor-pointer',
        isPicked && 'bg-accent hover:bg-accent',
      )}
      onClick={disabled ? undefined : () => onToggle(proposal.id)}
    >
      {/* The checkbox toggles the row itself; its click must not reach the row. */}
      <TableCell onClick={(event) => event.stopPropagation()}>
        <Checkbox
          checked={isPicked}
          disabled={disabled}
          aria-label={t('decisions.proposals.exportPickSelectProposalLabel', {
            title: fields.title,
          })}
          onCheckedChange={() => onToggle(proposal.id)}
        />
      </TableCell>
      <TableCell>
        <div dir="auto" className="truncate ltr:text-left rtl:text-right">
          {fields.title}
        </div>
        {description ? (
          <div
            dir="auto"
            className="truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
          >
            {description}
          </div>
        ) : null}
      </TableCell>
      <TableCell className="text-end tabular-nums">
        {fields.budget ?? <span className="text-muted-foreground">—</span>}
      </TableCell>
      <TableCell className="text-end tabular-nums">
        {proposal.createdAt ? (
          formatDate(proposal.createdAt, locale)
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
    </TableRow>
  );
};

function getShownPickState({
  shownIds,
  pickedIds,
}: {
  shownIds: readonly string[];
  pickedIds: ReadonlySet<string>;
}): ShownPickState {
  const pickedShownCount = shownIds.filter((id) => pickedIds.has(id)).length;
  if (pickedShownCount === 0) {
    return 'none';
  }
  return pickedShownCount === shownIds.length ? 'all' : 'some';
}

function setShownPicked({
  shownIds,
  pickedIds,
  isPicked,
}: {
  shownIds: readonly string[];
  pickedIds: ReadonlySet<string>;
  isPicked: boolean;
}): ReadonlySet<string> {
  const next = new Set(pickedIds);
  for (const id of shownIds) {
    if (isPicked) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
}

function togglePicked({
  id,
  pickedIds,
}: {
  id: string;
  pickedIds: ReadonlySet<string>;
}): ReadonlySet<string> {
  const next = new Set(pickedIds);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}
