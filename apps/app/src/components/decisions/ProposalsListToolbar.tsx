'use client';

import { trpc } from '@op/api/client';
import { SEARCH_MAX_LENGTH } from '@op/common/client';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@op/sense/Accordion';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { Checkbox } from '@op/sense/Checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@op/sense/Sheet';
import { cn } from '@op/sense/lib/utils';
import { skipToken } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { LuArrowUpDown, LuListFilter, LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { SearchField } from '@/components/SearchField';

import type { FilterBarSelectControl } from './FilterBar';
import type { ProposalLocationFilter } from './ProposalsMapView';
import { StickyFilterBar } from './StickyFilterBar';

export interface ProposalControls {
  search: string;
  setSearch: (value: string) => void;
  isSearchPending: boolean;
  selectedCategories: string[];
  setSelectedCategories: (categories: string[] | null) => void;
  sortOrder: string;
  setSortOrder: (sort: string) => void;
  categories: { id: string; name: string }[];
}

interface ProposalsListToolbarProps {
  pinOffset?: number;
  tabs?: ReactNode;
  header: ReactNode;
  controls: ProposalControls;
  filterSelect: FilterBarSelectControl & { sectionLabel: string };
  activeFilterCount: number;
  onClearFilters: () => void;
  resultCount: number;
  countsFilter: ProposalLocationFilter | null;
  showStatusCounts: boolean;
  children?: ReactNode;
}

export const ProposalsListToolbar = ({
  pinOffset,
  tabs,
  header,
  controls,
  filterSelect,
  activeFilterCount,
  onClearFilters,
  resultCount,
  countsFilter,
  showStatusCounts,
  children,
}: ProposalsListToolbarProps) => (
  <StickyFilterBar pinOffset={pinOffset}>
    {tabs ?? header}
    <div className="flex flex-wrap items-center gap-2 max-md:basis-full md:ms-auto">
      <ExpandingSearch
        value={controls.search}
        onChange={controls.setSearch}
        isPending={controls.isSearchPending}
      />
      <FilterSheet
        controls={controls}
        filterSelect={filterSelect}
        activeFilterCount={activeFilterCount}
        onClearFilters={onClearFilters}
        resultCount={resultCount}
        countsFilter={countsFilter}
        showStatusCounts={showStatusCounts}
      />
      <SortMenu value={controls.sortOrder} onChange={controls.setSortOrder} />
      {children}
    </div>
    {tabs ? <div className="-mt-2 basis-full">{header}</div> : null}
  </StickyFilterBar>
);

const ExpandingSearch = ({
  value,
  onChange,
  isPending,
}: {
  value: string;
  onChange: (value: string) => void;
  isPending: boolean;
}) => {
  const t = useTranslations('decisions.proposals');
  const [isExpanded, setIsExpanded] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  if (!isExpanded && !value) {
    return (
      <Button
        ref={triggerRef}
        variant="outline"
        size="icon"
        aria-label={t('searchProposalsLabel')}
        onClick={() => setIsExpanded(true)}
      >
        <LuSearch className="size-4" />
      </Button>
    );
  }

  return (
    <div
      className="w-full sm:w-64"
      onFocus={() => setIsExpanded(true)}
      onBlur={(event) => {
        if (!value && !event.currentTarget.contains(event.relatedTarget)) {
          setIsExpanded(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !value) {
          setIsExpanded(false);
          requestAnimationFrame(() => triggerRef.current?.focus());
        }
      }}
    >
      <SearchField
        className="md:w-full"
        value={value}
        onChange={onChange}
        isPending={isPending}
        label={t('searchProposalsLabel')}
        maxLength={SEARCH_MAX_LENGTH}
        autoFocus={isExpanded}
      />
    </div>
  );
};

const FilterSheet = ({
  controls,
  filterSelect,
  activeFilterCount,
  onClearFilters,
  resultCount,
  countsFilter,
  showStatusCounts,
}: Pick<
  ProposalsListToolbarProps,
  | 'controls'
  | 'filterSelect'
  | 'activeFilterCount'
  | 'onClearFilters'
  | 'resultCount'
  | 'countsFilter'
  | 'showStatusCounts'
>) => {
  const t = useTranslations('decisions.proposals');
  const { sectionLabel, ...statusFilter } = filterSelect;
  const [isOpen, setIsOpen] = useState(false);

  // Not suspense: the counts are decoration, and the sheet must open (and stay
  // usable) before they land or if they fail.
  const { data: counts } = trpc.decision.getProposalFilterCounts.useQuery(
    isOpen && countsFilter ? countsFilter : skipToken,
    { placeholderData: (previous) => previous },
  );

  const statusCounts: Record<string, number | null | undefined> =
    showStatusCounts && counts
      ? {
          all: counts.statuses.all,
          'not-advanced': counts.statuses.notAdvanced,
          liked: counts.statuses.liked,
        }
      : {};
  const categoryCounts = new Map(
    counts?.categories.map((row) => [row.categoryId, row.count]),
  );

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger render={<Button variant="outline" />}>
        <LuListFilter data-icon="inline-start" className="size-4" />
        {t('filterAction')}
        {activeFilterCount > 0 && (
          <>
            <Badge aria-hidden className="ms-1">
              {activeFilterCount}
            </Badge>
            <span className="sr-only">
              {t('activeFilterCount', { count: activeFilterCount })}
            </span>
          </>
        )}
      </SheetTrigger>
      <SheetContent side="inline-end" className="w-full gap-0 sm:max-w-sm">
        <SheetHeader className="border-b">
          <SheetTitle>{t('filterProposalsLabel')}</SheetTitle>
        </SheetHeader>
        <Accordion
          multiple
          defaultValue={['status', 'category']}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <FilterSection value="status" title={sectionLabel}>
            <RadioGroup
              aria-label={statusFilter.label}
              value={statusFilter.value}
              onValueChange={(next) => {
                const selected = statusFilter.items.find(
                  (item) => item.id === next,
                );
                if (selected) {
                  statusFilter.onChange(selected.id);
                }
              }}
              className="gap-0"
            >
              {statusFilter.items.map((item) => (
                <FilterOption
                  key={item.id}
                  control={
                    <RadioGroupItem
                      value={item.id}
                      disabled={item.isDisabled}
                    />
                  }
                  label={item.label}
                  count={statusCounts[item.id]}
                />
              ))}
            </RadioGroup>
          </FilterSection>
          {controls.categories.length > 0 && (
            <FilterSection value="category" title={t('categorySectionLabel')}>
              <div role="group" aria-label={t('filterByCategoryLabel')}>
                {controls.categories.map((category) => (
                  <FilterOption
                    key={category.id}
                    control={
                      <Checkbox
                        checked={controls.selectedCategories.includes(
                          category.id,
                        )}
                        onCheckedChange={(checked) =>
                          controls.setSelectedCategories(
                            checked
                              ? [...controls.selectedCategories, category.id]
                              : controls.selectedCategories.filter(
                                  (id) => id !== category.id,
                                ),
                          )
                        }
                      />
                    }
                    label={<bdi>{category.name}</bdi>}
                    count={
                      counts ? (categoryCounts.get(category.id) ?? 0) : null
                    }
                  />
                ))}
              </div>
            </FilterSection>
          )}
        </Accordion>
        <p className="sr-only" aria-live="polite">
          {t('proposalCount', { count: resultCount })}
        </p>
        <SheetFooter className="flex-row items-center justify-between">
          <Button
            variant="link"
            disabled={activeFilterCount === 0}
            onClick={onClearFilters}
          >
            {t('clearAllFiltersAction')}
          </Button>
          <SheetClose render={<Button />}>
            {t('showResultsAction', { count: resultCount })}
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
};

const FilterSection = ({
  value,
  title,
  children,
}: {
  value: string;
  title: string;
  children: ReactNode;
}) => (
  <AccordionItem value={value} className="px-6">
    <AccordionTrigger className="text-label hover:no-underline">
      {title}
    </AccordionTrigger>
    <AccordionContent className="pb-4">{children}</AccordionContent>
  </AccordionItem>
);

const FilterOption = ({
  control,
  label,
  count,
}: {
  control: ReactNode;
  label: ReactNode;
  count?: number | null;
}) => {
  const t = useTranslations('decisions.proposals');
  const hasCount = count !== undefined && count !== null;

  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2 hover:bg-muted">
      {control}
      <span className="min-w-0">{label}</span>
      {hasCount && (
        <>
          <span
            aria-hidden
            className={cn(
              'ms-auto tabular-nums',
              count === 0 && 'text-muted-foreground',
            )}
          >
            {count}
          </span>
          <span className="sr-only">
            {`, ${t('proposalCount', { count })}`}
          </span>
        </>
      )}
    </label>
  );
};

const SortMenu = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (sort: string) => void;
}) => {
  const t = useTranslations('decisions.proposals');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" aria-label={t('sortProposalsLabel')} />
        }
      >
        <LuArrowUpDown data-icon="inline-start" className="size-4" />
        {t('sortAction')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          <DropdownMenuRadioItem value="newest">
            {t('sortNewestOption')}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="oldest">
            {t('sortOldestOption')}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
