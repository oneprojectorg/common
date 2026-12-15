'use client';

import { SEARCH_MAX_LENGTH } from '@op/common/client';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@op/sense/Accordion';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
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
import { type ReactNode, useRef, useState } from 'react';
import { LuArrowUpDown, LuListFilter, LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { SearchField } from '@/components/SearchField';

import type { FilterBarSelectControl } from './FilterBar';
import { StickyFilterBar } from './StickyFilterBar';
import { ALL_CATEGORIES } from './proposalFilterQuery';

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
  /** Leads the row; the header then sits on its own row below. */
  tabs?: ReactNode;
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
  tabs,
  header,
  controls,
  filterSelect,
  activeFilterCount,
  onClearFilters,
  resultCount,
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
      />
      <SortMenu value={controls.sortOrder} onChange={controls.setSortOrder} />
      {children}
    </div>
    {tabs ? <div className="basis-full">{header}</div> : null}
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
}: Pick<
  ProposalsListToolbarProps,
  | 'controls'
  | 'filterSelect'
  | 'activeFilterCount'
  | 'onClearFilters'
  | 'resultCount'
>) => {
  const t = useTranslations('decisions.proposals');
  const { sectionLabel, ...statusFilter } = filterSelect;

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
      <SheetContent side="inline-end" className="w-full gap-0 sm:max-w-sm">
        <SheetHeader className="border-b">
          <SheetTitle>{t('filterProposalsLabel')}</SheetTitle>
        </SheetHeader>
        <Accordion
          multiple
          defaultValue={['status', 'category']}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <FilterSection
            value="status"
            title={sectionLabel}
            filter={statusFilter}
          />
          <FilterSection
            value="category"
            title={t('categorySectionLabel')}
            filter={{
              label: t('filterByCategoryLabel'),
              value: controls.selectedCategory,
              onChange: controls.setSelectedCategory,
              items: [
                { id: ALL_CATEGORIES, label: t('allCategoriesOption') },
                ...controls.categories.map((category) => ({
                  id: category.id,
                  label: <bdi>{category.name}</bdi>,
                })),
              ],
            }}
          />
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
  filter,
}: {
  value: string;
  title: string;
  filter: FilterBarSelectControl;
}) => (
  <AccordionItem value={value} className="px-6">
    <AccordionTrigger className="text-label hover:no-underline">
      {title}
    </AccordionTrigger>
    <AccordionContent className="pb-4">
      <RadioGroup
        aria-label={filter.label}
        value={filter.value}
        onValueChange={(next) => {
          const selected = filter.items.find((item) => item.id === next);
          if (selected) {
            filter.onChange(selected.id);
          }
        }}
        className="gap-0"
      >
        {filter.items.map((item) => (
          <label
            key={item.id}
            className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2 hover:bg-muted"
          >
            <RadioGroupItem value={item.id} disabled={item.isDisabled} />
            <span className="min-w-0">{item.label}</span>
          </label>
        ))}
      </RadioGroup>
    </AccordionContent>
  </AccordionItem>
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
