'use client';

import { formatAwardedAmount } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { ResultsDisplay } from '@op/common/client';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { StatusBadge } from '@op/sense/StatusBadge';
import type { ReactNode } from 'react';
import { LuLeaf } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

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
  action,
}: {
  slug: string;
  instanceId: string;
  /** Prices an award made to a proposal that asked for no budget. */
  processCurrency: string;
  /** Decision profile slug for building proposal links in the new route structure */
  decisionSlug?: string;
  display: ResultsDisplay;
  /** A control beside the heading, shown only when there are results. Omit for none. */
  action?: ReactNode;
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

  const { items: proposals, total, isCountedByPoints } = instanceResults;

  if (!proposals || proposals.length === 0) {
    return <NoProposalsFound />;
  }

  const showVotes = slug !== 'cowop' && Boolean(resultStats?.membersVoted);

  return (
    <ProposalListSection
      heading={t('decisions.proposals.selectedProposalCount', {
        count: total,
      })}
      action={action}
    >
      {isCountedByPoints ? <HowResultsWereCounted /> : null}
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
              totalVotes={showVotes ? (proposal.voteCount ?? 0) : undefined}
              status={
                proposal.rankPoints != null &&
                proposal.selectionRank != null ? (
                  <Badge variant="secondary">
                    {t('decisions.rankPointsBadge', {
                      place: proposal.selectionRank,
                      points: proposal.rankPoints,
                    })}
                  </Badge>
                ) : undefined
              }
              awardedLabel={
                awardedText ? (
                  <StatusBadge variant="success" icon={false}>
                    {t('decisions.amountAwarded', { amount: awardedText })}
                  </StatusBadge>
                ) : undefined
              }
            />
          );
        })}
      </ProposalMasonry>
    </ProposalListSection>
  );
};

const HowResultsWereCounted = () => {
  const t = useTranslations('decisions');
  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant="link" className="-mt-2 self-start px-0" />}
      >
        {t('howResultsCountedAction')}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('pointsOrderTitle')}</DialogTitle>
          <DialogDescription>{t('pointsOrderBody')}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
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
