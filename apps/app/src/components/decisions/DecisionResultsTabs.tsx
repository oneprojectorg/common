'use client';

import { BadgeNumber } from '@op/sense/Badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { cn } from '@op/sense/lib/utils';
import { parseAsString, useQueryState } from 'nuqs';
import { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

/** The query parameter that holds the open tab of the results page. */
export const RESULTS_TAB_PARAM = 'tab';

export const DecisionResultsTabs = ({
  children,
  className,
  showBallotTab = true,
  showMyProposalsTab = true,
  additionalTabs,
}: {
  children: ReactNode;
  className?: string;
  /** `DecisionResultsTabTrigger`s after the built-in ones. Their panels go in `children`. */
  additionalTabs?: ReactNode;
  /** Whether to surface the "My ballot" tab — only when a voting phase took place. */
  showBallotTab?: boolean;
  /** Needs a profile to filter on. */
  showMyProposalsTab?: boolean;
}) => {
  const t = useTranslations('decisions');
  // In the URL, so a link can open a tab, for example the Projects tab.
  const [tab, setTab] = useQueryState(
    RESULTS_TAB_PARAM,
    parseAsString.withDefault('funded'),
  );

  return (
    <Tabs
      className={cn('gap-6', className)}
      value={tab}
      onValueChange={(value) => {
        if (typeof value === 'string') {
          void setTab(value);
        }
      }}
    >
      {/* The rail lives on a wrapper, not the list — sense's `line` variant
          draws the active indicator only. Mirrors ReviewPage's tab row. */}
      <div className="w-full overflow-x-auto border-b">
        <TabsList
          variant="line"
          className="flex gap-6"
          aria-label={t('resultsSectionsLabel')}
        >
          <TabsTrigger value="funded">
            {t('review.selectedProposalsHeading')}
          </TabsTrigger>
          <TabsTrigger value="all-proposals">
            {t('proposals.allProposalsOption')}
          </TabsTrigger>
          {showMyProposalsTab ? (
            <TabsTrigger value="my-proposals">
              {t('proposals.myProposalsOption')}
            </TabsTrigger>
          ) : null}
          {showBallotTab ? (
            <TabsTrigger value="ballot">
              {t('proposals.myBallotOption')}
            </TabsTrigger>
          ) : null}
          {additionalTabs}
        </TabsList>
      </div>
      {children}
    </Tabs>
  );
};

/** A tab trigger for `additionalTabs`. */
export const DecisionResultsTabTrigger = ({
  value,
  count,
  children,
}: {
  value: string;
  /** A number after the label. Omit it, or pass 0, for no number. */
  count?: number;
  children: ReactNode;
}) => {
  return (
    <TabsTrigger value={value}>
      {children}
      {count ? (
        <>
          {/* Keeps the label and the number apart in the tab's name. */}{' '}
          <BadgeNumber variant="secondary">{count}</BadgeNumber>
        </>
      ) : null}
    </TabsTrigger>
  );
};

export const DecisionResultsTabPanel = ({
  value,
  children,
}: {
  value: string;
  children: ReactNode;
}) => {
  return (
    <TabsContent value={value} className="grow">
      {children}
    </TabsContent>
  );
};
