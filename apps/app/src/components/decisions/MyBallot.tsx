'use client';

import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@op/sense/Empty';
import { LuLeaf } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProposalCardView } from './ProposalCard';
import { ProposalListSection } from './ProposalListSection';
import { ProposalMasonry } from './ProposalMasonry';
import { useOpenProposalInSheet } from './ProposalSheet/proposalSheetState';
import { VoteCheckbox } from './VoteCheckbox';
import { getBallotRank } from './ballot';
import { proposalHref } from './proposalHrefs';

export const NoVoteFound = () => {
  const t = useTranslations();
  return (
    <Empty className="border-0">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuLeaf className="size-6" />
        </EmptyMedia>
        <EmptyTitle>{t('decisions.review.noVoteCast')}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
};

export const MyBallot = ({
  slug,
  instanceId,
  decisionSlug,
}: {
  slug: string;
  instanceId: string;
  /** Decision profile slug for building proposal links */
  decisionSlug?: string;
}) => {
  const user = useUser();

  if (!user.user?.id) {
    return <NoVoteFound />;
  }

  const [voteStatus] = trpc.decision.getVotingStatus.useSuspenseQuery({
    processInstanceId: instanceId,
  });

  if (!voteStatus.hasVoted || !voteStatus.voteSubmission) {
    return <NoVoteFound />;
  }

  return (
    <MyBallotProposals
      slug={slug}
      instanceId={instanceId}
      decisionSlug={decisionSlug}
      votedByProfileId={voteStatus.voteSubmission.submittedByProfileId}
      rankedProposalIds={
        voteStatus.voteSubmission.ranked
          ? voteStatus.voteSubmission.selectedProposalIds
          : undefined
      }
    />
  );
};

const MyBallotProposals = ({
  slug,
  instanceId,
  decisionSlug,
  votedByProfileId,
  rankedProposalIds,
}: {
  slug: string;
  instanceId: string;
  decisionSlug?: string;
  votedByProfileId: string;
  /** The ballot in rank order; undefined when the phase isn't ranked. */
  rankedProposalIds?: string[];
}) => {
  const t = useTranslations();
  const openInSheet = useOpenProposalInSheet();

  const [{ items: proposals, total }] =
    trpc.decision.listProposals.useSuspenseQuery({
      processInstanceId: instanceId,
      votedByProfileId,
    });

  return (
    <ProposalListSection
      heading={t('decisions.proposals.proposalCount', {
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
          const rank = rankedProposalIds
            ? getBallotRank({ ballotIds: rankedProposalIds, id: proposal.id })
            : undefined;

          return (
            <ProposalCardView
              key={proposal.id}
              proposal={proposal}
              href={viewHref}
              onTitleClick={openInSheet(proposal.profileId)}
              selected
              headerBadge={null}
              // `voteCount` is null until results are published — a bare
              // "0 Total Votes" then would misreport the tally, so the votes
              // row stays hidden (same rule as the funded-proposals tab).
              totalVotes={proposal.voteCount ?? undefined}
              aside={
                <VoteCheckbox
                  ranked={!!rankedProposalIds}
                  rank={rank}
                  checked
                  disabled
                  aria-label={
                    rank === undefined
                      ? t('decisions.proposals.selectedProposalLabel')
                      : t('decisions.proposals.votedRankedProposalLabel', {
                          rank,
                        })
                  }
                />
              }
            />
          );
        })}
      </ProposalMasonry>
    </ProposalListSection>
  );
};
