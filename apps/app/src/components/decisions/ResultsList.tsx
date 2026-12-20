'use client';

import { formatAwardedAmount } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { ResultsDisplay } from '@op/common/client';
import { BadgeNumber } from '@op/sense/Badge';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { StatusBadge } from '@op/sense/StatusBadge';
import { LuLeaf } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useProposalProjectActions } from '@/components/projects/ProposalProjects/useProposalProjectActions';

import { getAllocatedAmount } from './BudgetDisplay';
import { ProposalCardView } from './ProposalCard';
import { ProposalListSection } from './ProposalListSection';
import { ProposalMasonry } from './ProposalMasonry';
import { useOpenProposalInSheet } from './ProposalSheet/proposalSheetState';
import { resolveProposalSystemFields } from './proposalContentUtils';
import { proposalHref } from './proposalHrefs';

export const ResultsList = ({
  slug,
  instanceId,
  decisionSlug,
  processCurrency,
  display,
}: {
  slug: string;
  instanceId: string;
  /** Prices an award made to a proposal that asked for no budget. */
  processCurrency: string;
  /** Decision profile slug for building proposal links in the new route structure */
  decisionSlug?: string;
  display: ResultsDisplay;
}) => {
  const t = useTranslations();
  const openInSheet = useOpenProposalInSheet();

  const [[instanceResults, resultStats]] = trpc.useSuspenseQueries((t) => [
    t.decision.getInstanceResults({
      instanceId,
    }),
    t.decision.getResultsStats({
      instanceId,
    }),
  ]);

  const { items: proposals, total } = instanceResults;
  const projectActions = useProposalProjectActions({
    instanceId,
    proposals,
  });

  if (!proposals || proposals.length === 0) {
    return <NoProposalsFound />;
  }

  const showVotes = slug !== 'cowop' && Boolean(resultStats?.membersVoted);

  return (
    <ProposalListSection
      heading={t('decisions.proposals.selectedProposalCount', {
        count: total,
      })}
    >
      <ProposalMasonry>
        {proposals.map((proposal) => {
          const viewHref = proposalHref({
            profileId: proposal.profileId,
            decisionSlug,
            slug,
            instanceId,
          });

          const awardedText =
            proposal.allocated != null
              ? formatAwardedAmount(
                  getAllocatedAmount({
                    allocated: proposal.allocated,
                    budget: resolveProposalSystemFields(proposal).budget,
                    processCurrency,
                  }),
                )
              : undefined;

          const awardedBadge = awardedText ? (
            <StatusBadge variant="success" icon={false}>
              {t('decisions.amountAwarded', { amount: awardedText })}
            </StatusBadge>
          ) : undefined;

          const votes = showVotes ? (proposal.voteCount ?? 0) : undefined;
          const { rankPoints, selectionRank } = proposal;

          if (rankPoints != null && selectionRank != null) {
            return (
              <ProposalCardView
                key={proposal.id}
                proposal={proposal}
                href={viewHref}
                onTitleClick={openInSheet(proposal.profileId)}
                headerBadge={
                  <RankedResultBadge
                    place={selectionRank}
                    points={rankPoints}
                    voters={votes}
                  />
                }
                showMetrics
                showDescription={display === 'full'}
                // The badge carries the votes, so the award takes the footer.
                status={awardedBadge}
                aside={projectActions.getSelectControl(proposal)}
                selected={projectActions.isSelected(proposal.id)}
                actions={projectActions.getAction(proposal.id)}
              />
            );
          }

          return (
            <ProposalCardView
              key={proposal.id}
              proposal={proposal}
              href={viewHref}
              onTitleClick={openInSheet(proposal.profileId)}
              // No status badge: every card here is a result selection, so
              // "Selected" would only repeat the heading above.
              headerBadge={null}
              showMetrics
              showDescription={display === 'full'}
              totalVotes={votes}
              awardedLabel={awardedBadge}
              aside={projectActions.getSelectControl(proposal)}
              selected={projectActions.isSelected(proposal.id)}
              actions={projectActions.getAction(proposal.id)}
            />
          );
        })}
      </ProposalMasonry>
      {projectActions.bar}
    </ProposalListSection>
  );
};

const RankedResultBadge = ({
  place,
  points,
  voters,
}: {
  place: number;
  points: number;
  /** Left out where the page hides vote counts. */
  voters?: number;
}) => {
  const t = useTranslations('decisions');
  return (
    <StatusBadge
      icon={false}
      className="h-auto min-h-9 max-w-full gap-2 bg-muted whitespace-normal tabular-nums"
    >
      <span className="sr-only">{t('review.placeLabel')} </span>
      <BadgeNumber variant="success" className="text-sm">
        {place}
      </BadgeNumber>
      <span>
        {voters == null
          ? t('review.pointsCount', { count: points })
          : t('rankPointsFromVoters', { points, voters })}
      </span>
    </StatusBadge>
  );
};

const NoProposalsFound = () => {
  const t = useTranslations();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuLeaf className="size-6" />
        </EmptyMedia>
        <EmptyTitle render={<h3 />}>{t('decisions.noResultsYet')}</EmptyTitle>
        <EmptyDescription>
          {t('decisions.resultsInProgressNotice')}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};
