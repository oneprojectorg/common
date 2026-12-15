'use client';

import type { ProposalFilter } from '@op/api/encoders';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { ProposalFilterItem } from './proposalFilterQuery';

/** A tab after the filter tabs. Its panel takes the place of the list. */
export interface ProposalFilterExtraTab {
  id: string;
  label: string;
  isSelected: boolean;
  onSelectedChange: (isSelected: boolean) => void;
  panel: ReactNode;
}

// One panel, always the active one, so switching re-renders the list in place
// instead of remounting it. Base UI only registers the mounted panel, so
// inactive tabs carry no `aria-controls`.
export const ProposalFilterTabs = ({
  items,
  value,
  onValueChange,
  extraTab,
  children,
}: {
  items: ProposalFilterItem[];
  value: ProposalFilter;
  onValueChange: (filter: ProposalFilter) => void;
  extraTab?: ProposalFilterExtraTab;
  children: ReactNode;
}) => {
  const t = useTranslations('decisions.proposals');
  const isExtraTabSelected = extraTab?.isSelected ?? false;
  const selectedTab = extraTab && isExtraTabSelected ? extraTab.id : value;

  return (
    <Tabs
      className="gap-6"
      value={selectedTab}
      // Base UI hands back an untyped value; the lookup is the type guard.
      onValueChange={(next) => {
        if (extraTab && next === extraTab.id) {
          extraTab.onSelectedChange(true);
          return;
        }
        const selected = items.find((item) => item.id === next);
        if (selected && !selected.isDisabled) {
          extraTab?.onSelectedChange(false);
          onValueChange(selected.id);
        }
      }}
    >
      {/* On a wrapper: sense's `line` variant draws only the indicator. */}
      <div className="w-full overflow-x-auto border-b">
        <TabsList
          variant="line"
          className="flex gap-6"
          aria-label={t('filterProposalsLabel')}
        >
          {items.map((item) => (
            <TabsTrigger
              key={item.id}
              value={item.id}
              disabled={item.isDisabled}
            >
              {item.label}
            </TabsTrigger>
          ))}
          {extraTab ? (
            <TabsTrigger value={extraTab.id}>{extraTab.label}</TabsTrigger>
          ) : null}
        </TabsList>
      </div>
      {/* `relative` so the sticky bar's pin sentinel anchors at the bar, not a
          tab-bar height above it. */}
      <TabsContent
        value={selectedTab}
        className="relative flex grow flex-col gap-6"
      >
        {extraTab && isExtraTabSelected ? extraTab.panel : children}
      </TabsContent>
    </Tabs>
  );
};
