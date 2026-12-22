'use client';

import { isolateBidi } from '@/utils/isolateBidi';
import { Header3 } from '@op/sense/Header';

import { useTranslations } from '@/lib/i18n';

import { FilterBarActions } from './FilterBar';
import { ProposalCount } from './ProposalCount';
import { ProposalViewToggle } from './ProposalViewToggle';
import type { ProposalView } from './proposalViews';

interface ProposalViewControls {
  value: ProposalView;
  views: readonly ProposalView[];
  onChange: (next: ProposalView) => void;
}

// Desktop-only: below `sm` the floating `MobileViewSwitch` takes its place.
export const ProposalsViewSwitch = ({
  view,
}: {
  view: ProposalViewControls;
}) => (
  <FilterBarActions className="hidden sm:flex">
    <ProposalViewToggle
      value={view.value}
      views={view.views}
      onChange={view.onChange}
    />
  </FilterBarActions>
);

export const ProposalsListHeader = ({
  count,
  total,
  term,
}: {
  count: number;
  total: number;
  /** The voter's taxonomy term label, on the tab scoped to it. */
  term?: string;
}) => (
  // The count is the only feedback a screen reader gets that a filter landed.
  <span role="status" aria-live="polite">
    {term ? (
      <ProposalCountInTerm count={count} term={term} />
    ) : (
      <ProposalCount count={count} total={total} />
    )}
  </span>
);

export const MyProposalsHeader = () => {
  const t = useTranslations();

  return <Header3>{t('decisions.proposals.myProposalsOption')}</Header3>;
};

// "328 proposals in <term>": the term already names the pool, so no "of N".
// The label is admin-authored and may run against the page direction; the
// message is a plain string, so it is isolated with Unicode marks rather
// than `<bdi>`.
const ProposalCountInTerm = ({
  count,
  term,
}: {
  count: number;
  term: string;
}) => {
  const t = useTranslations('decisions.proposals');

  return (
    <span className="text-sm text-muted-foreground">
      {t('proposalCountInCategory', { count, term: isolateBidi(term) })}
    </span>
  );
};
