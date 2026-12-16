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
  renderBar,
  children,
}: {
  items: ProposalFilterItem[];
  value: ProposalFilter;
  onValueChange: (filter: ProposalFilter) => void;
  extraTab?: ProposalFilterExtraTab;
  renderBar: (tabList: ReactNode) => ReactNode;
  children: ReactNode;
}) => {
  const t = useTranslations('decisions.proposals');
  const isExtraTabSelected = extraTab?.isSelected ?? false;
  const selectedTab = extraTab && isExtraTabSelected ? extraTab.id : value;

  // Scrolls rather than clips when the tabs outgrow a phone's width.
  const tabList = (
    <div className="max-w-full min-w-0 overflow-x-auto">
      <TabsList aria-label={t('filterProposalsLabel')}>
        {items.map((item) => (
          <TabsTrigger key={item.id} value={item.id} disabled={item.isDisabled}>
            {item.label}
          </TabsTrigger>
        ))}
        {extraTab ? (
          <TabsTrigger value={extraTab.id}>{extraTab.label}</TabsTrigger>
        ) : null}
      </TabsList>
    </div>
  );

  // `relative` anchors the sticky bar's pin sentinel at the bar.
  return (
    <Tabs
      className="relative gap-6"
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
      {isExtraTabSelected ? tabList : renderBar(tabList)}
      <TabsContent value={selectedTab} className="flex grow flex-col gap-6">
        {extraTab && isExtraTabSelected ? extraTab.panel : children}
      </TabsContent>
    </Tabs>
  );
};
