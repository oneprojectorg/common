'use client';

import type { DecisionAccess } from '@op/api/encoders';
import type { Proposal } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from '@op/sense/Empty';
import { LuLeaf } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProposalBrowseCard } from './ProposalBrowseCard';
import { ProposalMasonry } from './ProposalMasonry';
import { VotingBallotBarSpacer } from './VotingBallotProvider';
import { VotingProposalCard } from './VotingProposalCard';
import { proposalHref } from './proposalHrefs';

export interface ProposalsProps {
  proposals?: Proposal[];
  instanceId: string;
  slug: string;
  /** Decision profile slug for building proposal links */
  decisionSlug?: string;
  permissions?: DecisionAccess | null;
  hasFilter: boolean;
  /** Applied search term — named in the empty state when it returns nothing. */
  searchQuery?: string;
  /** Resets every filter from the empty state. */
  onClearFilters?: () => void;
  /** Voting is open: the cards are the ballot of a `VotingBallotProvider` above. */
  isVotingEnabled?: boolean;
  /** When true, new proposals are hidden by default in the current phase. */
  proposalsHidden?: boolean;
  /** Next page fetching — appends loading skeletons into the masonry. */
  isFetchingNextPage?: boolean;
}

export const ProposalsGrid = ({
  proposalIdsWithRevisionRequest,
  ...props
}: ProposalsProps & {
  proposalIdsWithRevisionRequest?: Set<string>;
}) => {
  if (props.isVotingEnabled) {
    return <VotingProposalsList {...props} />;
  }

  return (
    <ViewProposalsList
      {...props}
      proposalIdsWithRevisionRequest={proposalIdsWithRevisionRequest}
    />
  );
};

export interface NoProposalsFoundProps {
  hasFilter: boolean;
  /** The applied search term, quoted back so the miss names itself. */
  searchQuery?: string;
  /** Resets search, category and the All/Mine/Shortlisted filter. */
  onClearFilters?: () => void;
}

/**
 * Empty state for every filtered proposal surface — the grid, the voting list,
 * and the map's list column. Names the search term that missed, and offers the
 * way out of a filter that returned nothing.
 */
export const NoProposalsFound = ({
  hasFilter,
  searchQuery,
  onClearFilters,
}: NoProposalsFoundProps) => {
  const t = useTranslations();

  // A search names itself; the generic filter copy only has to cover the rest.
  // Curly quotes, not straight: ICU reads `'{` as the start of an escaped
  // literal, which would print the placeholder instead of the term.
  const title = searchQuery
    ? t('decisions.proposals.noProposalsForQuery', { query: searchQuery })
    : hasFilter
      ? t('decisions.proposals.noProposalsForFilters')
      : t('decisions.proposals.noProposalsYet');

  // Under a search the term is already in the title, so the only line worth
  // adding is the one that explains a miss the reader can see is wrong.
  const description = searchQuery
    ? null
    : hasFilter
      ? t('decisions.proposals.adjustFiltersHint')
      : t('decisions.proposals.noProposalsFirstHint');

  return (
    <Empty className="border-0">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuLeaf className="size-6" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {hasFilter && onClearFilters && (
        <EmptyContent>
          <Button variant="link" size="inline" onClick={onClearFilters}>
            {t('decisions.proposals.clearFiltersAction')}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
};

const HiddenProposalsEmptyState = () => {
  const t = useTranslations();

  return (
    <Empty className="border-0">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuLeaf className="size-6" />
        </EmptyMedia>
        <EmptyDescription>
          {t('decisions.proposals.myProposalsEmptyHint')}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};

const VotingProposalsList = ({
  proposals,
  instanceId,
  slug,
  decisionSlug,
  hasFilter,
  searchQuery,
  onClearFilters,
  proposalsHidden,
  isFetchingNextPage,
}: ProposalsProps) => {
  if (!proposals || proposals.length === 0) {
    if (proposalsHidden && !hasFilter) {
      return <HiddenProposalsEmptyState />;
    }
    return (
      <NoProposalsFound
        hasFilter={hasFilter}
        searchQuery={searchQuery}
        onClearFilters={onClearFilters}
      />
    );
  }

  return (
    <>
      <ProposalMasonry loadingMore={isFetchingNextPage}>
        {proposals.map((proposal) => (
          <VotingProposalCard
            key={proposal.id}
            proposal={proposal}
            href={proposalHref({
              profileId: proposal.profileId,
              decisionSlug,
              slug,
              instanceId,
            })}
          />
        ))}
      </ProposalMasonry>

      <VotingBallotBarSpacer />
    </>
  );
};

const ViewProposalsList = ({
  proposals,
  instanceId,
  slug,
  decisionSlug,
  permissions,
  hasFilter,
  searchQuery,
  onClearFilters,
  proposalsHidden,
  isFetchingNextPage,
  proposalIdsWithRevisionRequest,
}: ProposalsProps & {
  proposalIdsWithRevisionRequest?: Set<string>;
}) => {
  if (!proposals || proposals.length === 0) {
    if (proposalsHidden && !hasFilter) {
      return <HiddenProposalsEmptyState />;
    }
    return (
      <NoProposalsFound
        hasFilter={hasFilter}
        searchQuery={searchQuery}
        onClearFilters={onClearFilters}
      />
    );
  }

  return (
    <ProposalMasonry loadingMore={isFetchingNextPage}>
      {proposals.map((proposal) => (
        <ProposalBrowseCard
          key={proposal.id}
          proposal={proposal}
          instanceId={instanceId}
          slug={slug}
          decisionSlug={decisionSlug}
          permissions={permissions}
          hasRevisionRequest={proposalIdsWithRevisionRequest?.has(proposal.id)}
        />
      ))}
    </ProposalMasonry>
  );
};
