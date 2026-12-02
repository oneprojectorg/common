'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { Proposal, ProposalTemplateSchema } from '@op/common/client';
import { Skeleton } from '@op/sense/Skeleton';
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { useFormatter } from 'next-intl';
import { parseAsString, useQueryState } from 'nuqs';
import { Suspense, useEffect } from 'react';

import { useTranslations } from '@/lib/i18n';

import { CategoryFilterSelect } from '../CategoryFilterSelect';
import { FilterBar, FilterBarEnd, FilterBarStart } from '../FilterBar';
import { ProposalsLoadError } from '../ProposalsLoadError';
import { ALL_CATEGORIES } from '../proposalFilterQuery';
import { DevelopAdminExportAction } from './DevelopAdminExportAction';
import {
  DevelopEntriesCount,
  DevelopEntriesEmpty,
  DevelopEntriesNextPage,
  DevelopEntriesProvider,
  DevelopEntriesSearch,
  DevelopEntriesTable,
  DevelopEntryBudgetCell,
  DevelopEntryStatusCell,
  DevelopEntryStatusCellSkeleton,
  DevelopEntryTextCellSkeleton,
  DevelopEntryTitleCell,
  DevelopEntryTitleCellSkeleton,
  useDevelopEntries,
} from './DevelopEntriesParts';
import { getCategoryConfirmedAt } from './developCategoryStatus';

// Not `category`, which the proposals list uses.
const ENTRY_CATEGORY_PARAM = 'entryCategory';

export function DevelopAdminEntriesPanel({
  processInstanceId,
  phaseId,
  decisionSlug,
  entryName,
  proposalTemplate,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
  decisionSlug: string;
  entryName: string;
  /** The template of the contributing proposals, for the export. */
  proposalTemplate: ProposalTemplateSchema | null | undefined;
}) {
  const [categoryParam] = useEntryCategoryParam();
  // Used as given so the list does not wait for the categories; the filter
  // clears an unknown id once they load.
  const categoryId =
    categoryParam === ALL_CATEGORIES ? undefined : categoryParam;

  return (
    <DevelopEntriesProvider
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      categoryId={categoryId}
    >
      <div className="flex flex-col gap-10">
        <FilterBar>
          <FilterBarStart>
            <DevelopEntriesCount />
            <DevelopEntriesSearch />
          </FilterBarStart>
          <FilterBarEnd>
            <APIErrorBoundary fallbacks={{ default: () => null }}>
              <Suspense fallback={<CategoryFilterSkeleton />}>
                <DevelopAdminCategoryFilterSuspense
                  processInstanceId={processInstanceId}
                />
              </Suspense>
            </APIErrorBoundary>
            <DevelopAdminExportAction
              processInstanceId={processInstanceId}
              phaseId={phaseId}
              proposalTemplate={proposalTemplate}
            />
          </FilterBarEnd>
        </FilterBar>

        <APIErrorBoundary fallbacks={{ default: () => <ProposalsLoadError /> }}>
          <Suspense
            fallback={
              <DevelopAdminEntriesTableSkeleton entryName={entryName} />
            }
          >
            <DevelopAdminEntriesTableSuspense
              processInstanceId={processInstanceId}
              decisionSlug={decisionSlug}
              entryName={entryName}
            />
          </Suspense>
        </APIErrorBoundary>
      </div>
    </DevelopEntriesProvider>
  );
}

function DevelopAdminCategoryFilterSuspense({
  processInstanceId,
}: {
  processInstanceId: string;
}) {
  const [{ items: categories }] = trpc.decision.getCategories.useSuspenseQuery({
    processInstanceId,
  });
  const [categoryParam, setCategoryParam] = useEntryCategoryParam();
  const isKnownCategory =
    categoryParam === ALL_CATEGORIES ||
    categories.some((category) => category.id === categoryParam);

  // The param is untrusted: drop an id that names no category.
  useEffect(() => {
    if (!isKnownCategory) {
      void setCategoryParam(null);
    }
  }, [isKnownCategory, setCategoryParam]);

  return (
    <CategoryFilterSelect
      categories={categories}
      selectedCategory={isKnownCategory ? categoryParam : ALL_CATEGORIES}
      onSelectCategory={(category) => {
        void setCategoryParam(category === ALL_CATEGORIES ? null : category);
      }}
      className="w-full sm:w-48"
    />
  );
}

function DevelopAdminEntriesTableSuspense({
  processInstanceId,
  decisionSlug,
  entryName,
}: {
  processInstanceId: string;
  decisionSlug: string;
  entryName: string;
}) {
  const t = useTranslations();
  const { entries } = useDevelopEntries();
  const [{ items: categoryStatuses }] =
    trpc.decision.listCategoryReviewerStatus.useSuspenseQuery({
      processInstanceId,
    });
  const confirmedCategoryNames = new Set(
    categoryStatuses
      .filter((status) => getCategoryConfirmedAt(status) !== null)
      .map((status) => status.category.name),
  );

  if (entries.length === 0) {
    return (
      <DevelopEntriesEmpty
        narrowedDescription={t(
          'decisions.develop.noFilteredEntriesDescription',
        )}
      />
    );
  }

  return (
    <div className="flex flex-col">
      <DevelopEntriesTable entryName={entryName}>
        <DevelopAdminEntriesTableHeader entryName={entryName} />
        <TableBody>
          {entries.map((entry) => (
            <TableRow key={entry.id}>
              <DevelopEntryTitleCell
                entry={entry}
                decisionSlug={decisionSlug}
                isEditable={entry.isEditable === true}
              />
              <DevelopEntryCategoryCell entry={entry} />
              <DevelopEntryBudgetCell entry={entry} />
              <DevelopEntryStatusCell
                isCategoryConfirmed={isEntryCategoryConfirmed({
                  entry,
                  confirmedCategoryNames,
                })}
              />
            </TableRow>
          ))}
        </TableBody>
      </DevelopEntriesTable>

      <DevelopEntriesNextPage>
        {/* No header row here, so the cells carry the column widths. */}
        <DevelopEntriesTable entryName={entryName}>
          <TableBody>
            <DevelopAdminEntrySkeletonRows count={2} />
          </TableBody>
        </DevelopEntriesTable>
      </DevelopEntriesNextPage>
    </div>
  );
}

// Shared with the skeleton so its columns and height match.
function DevelopAdminEntriesTableHeader({ entryName }: { entryName: string }) {
  const t = useTranslations();

  return (
    <TableHeader>
      <TableRow>
        <TableHead scope="col">
          <bdi>{entryName}</bdi>
        </TableHead>
        <TableHead scope="col" className="w-48">
          {t('decisions.develop.categoryColumn')}
        </TableHead>
        <TableHead scope="col" className="w-30">
          {t('decisions.budgetLabel')}
        </TableHead>
        <TableHead scope="col" className="w-45">
          {t('decisions.develop.statusColumn')}
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

export function DevelopEntryCategoryCell({ entry }: { entry: Proposal }) {
  const format = useFormatter();
  const categories = entry.proposalData.category;

  return (
    <TableCell className="py-4">
      {categories.length > 0 ? (
        <span
          dir="auto"
          className="block truncate ltr:text-left rtl:text-right"
        >
          {format.list(
            categories.map((category) => <bdi key={category}>{category}</bdi>),
            { type: 'unit' },
          )}
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
    </TableCell>
  );
}

// An entry holds its category labels, which are the category names.
function isEntryCategoryConfirmed({
  entry,
  confirmedCategoryNames,
}: {
  entry: Proposal;
  confirmedCategoryNames: Set<string>;
}) {
  const categories = entry.proposalData.category;
  return (
    categories.length > 0 &&
    categories.every((category) => confirmedCategoryNames.has(category))
  );
}

function DevelopAdminEntrySkeletonRows({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, index) => (
        <TableRow key={index}>
          <DevelopEntryTitleCellSkeleton />
          <DevelopEntryTextCellSkeleton className="w-48" />
          <DevelopEntryTextCellSkeleton className="w-30" />
          <DevelopEntryStatusCellSkeleton className="w-45" />
        </TableRow>
      ))}
    </>
  );
}

function DevelopAdminEntriesTableSkeleton({
  entryName,
}: {
  entryName: string;
}) {
  return (
    <div className="flex flex-col" aria-hidden>
      <DevelopEntriesTable entryName={entryName}>
        <DevelopAdminEntriesTableHeader entryName={entryName} />
        <TableBody>
          <DevelopAdminEntrySkeletonRows count={4} />
        </TableBody>
      </DevelopEntriesTable>
    </div>
  );
}

// ResponsiveSelect caps its phone trigger at 12rem.
export function CategoryFilterSkeleton() {
  return <Skeleton aria-hidden className="h-11 w-full max-w-48 sm:w-48" />;
}

function useEntryCategoryParam() {
  return useQueryState(
    ENTRY_CATEGORY_PARAM,
    parseAsString.withDefault(ALL_CATEGORIES),
  );
}
