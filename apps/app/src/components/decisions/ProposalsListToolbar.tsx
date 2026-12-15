'use client';

import { SEARCH_MAX_LENGTH } from '@op/common/client';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@op/sense/Sheet';
import { type ReactNode, useRef, useState } from 'react';
import { LuArrowUpDown, LuListFilter, LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { SearchField } from '@/components/SearchField';

import { CategoryFilterSelect } from './CategoryFilterSelect';
import { FilterBarSelect, type FilterBarSelectControl } from './FilterBar';
import { StickyFilterBar } from './StickyFilterBar';

export interface ProposalControls {
  search: string;
  setSearch: (value: string) => void;
  isSearchPending: boolean;
  selectedCategory: string;
  setSelectedCategory: (category: string) => void;
  sortOrder: string;
  setSortOrder: (sort: string) => void;
  categories: { id: string; name: string }[];
}

interface ProposalsListToolbarProps {
  pinOffset?: number;
  header: ReactNode;
  controls: ProposalControls;
  filterSelect: FilterBarSelectControl & { sectionLabel: string };
  activeFilterCount: number;
  onClearFilters: () => void;
  resultCount: number;
  children?: ReactNode;
}

export const ProposalsListToolbar = ({
  pinOffset,
  header,
  controls,
  filterSelect,
  activeFilterCount,
  onClearFilters,
  resultCount,
  children,
}: ProposalsListToolbarProps) => (
  <StickyFilterBar pinOffset={pinOffset}>
    {header}
    <div className="ms-auto flex flex-wrap items-center gap-2">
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
      />
      <SortMenu value={controls.sortOrder} onChange={controls.setSortOrder} />
      {children}
    </div>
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
  const containerRef = useRef<HTMLDivElement>(null);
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
      ref={containerRef}
      className="w-full sm:w-64"
      onBlur={(event) => {
        if (!value && !containerRef.current?.contains(event.relatedTarget)) {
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
}: Pick<
  ProposalsListToolbarProps,
  | 'controls'
  | 'filterSelect'
  | 'activeFilterCount'
  | 'onClearFilters'
  | 'resultCount'
>) => {
  const t = useTranslations('decisions.proposals');
  const { sectionLabel, ...select } = filterSelect;

  return (
    <Sheet>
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
      <SheetContent side="inline-end" className="w-full sm:max-w-sm">
        <SheetHeader>
          <SheetTitle>{t('filterProposalsLabel')}</SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-6 overflow-y-auto px-6">
          <FilterSection label={sectionLabel}>
            <FilterBarSelect {...select} className="w-full" />
          </FilterSection>
          <FilterSection label={t('categorySectionLabel')}>
            <CategoryFilterSelect
              className="w-full"
              categories={controls.categories}
              selectedCategory={controls.selectedCategory}
              onSelectCategory={controls.setSelectedCategory}
            />
          </FilterSection>
        </div>
        <SheetFooter className="flex-row items-center justify-between">
          <Button
            variant="ghost"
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

// The select carries the accessible name; the visible label only repeats it.
const FilterSection = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-2">
    <span aria-hidden className="text-label font-medium">
      {label}
    </span>
    {children}
  </div>
);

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
