'use client';

import { type Proposal, isVotingEligible } from '@op/common/client';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { cn } from '@op/sense/lib/utils';
import type { ComponentProps } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import { ProposalCardMenu, ProposalCardView } from './ProposalCard';
import { useOpenProposalInSheet } from './ProposalSheet/proposalSheetState';
import { VoteCheckbox } from './VoteCheckbox';
import { useVotingBallot } from './VotingBallotProvider';
import { getBallotRank } from './ballot';

interface VotingProposalCardProps {
  proposal: Proposal;
  href: string;
  className?: string;
}

/**
 * A proposal while voting is open: a ballot toggle for the voter, the ballot
 * as cast once they voted, and a plain card when it is not on the ballot.
 */
export const VotingProposalCard = ({
  proposal,
  href,
  className,
}: VotingProposalCardProps) => {
  const t = useTranslations();
  const openInSheet = useOpenProposalInSheet();
  const {
    canManageProposals,
    isReadOnly,
    ranked,
    isBallotRanked,
    votedProposalIds,
    selectedIds,
    overBudgetHint,
    isOverBudget,
    toggleProposal,
  } = useVotingBallot();

  const isSelected = selectedIds.includes(proposal.id);
  // A proposal left behind in an earlier phase isn't on this ballot.
  const isEligibleForVote =
    isVotingEligible(proposal.status) && !proposal.isOutsideCurrentPhase;
  const isVotedFor = votedProposalIds.includes(proposal.id);
  const showCheckbox = !isReadOnly || isVotedFor;
  const showMenu = canManageProposals || !!proposal.isEditable;

  if (!isEligibleForVote) {
    return (
      <ProposalCardView
        proposal={proposal}
        className={className}
        aside={
          showMenu ? (
            <ProposalCardMenu
              proposal={proposal}
              canManage={canManageProposals}
            />
          ) : undefined
        }
        actions={
          <ReadProposalAction
            href={href}
            onClick={openInSheet(proposal.profileId)}
          />
        }
      />
    );
  }

  // Ballot view: after voting, show a simpler card with clickable title
  if (isReadOnly) {
    const votedRank = isBallotRanked
      ? getBallotRank({ ballotIds: votedProposalIds, id: proposal.id })
      : undefined;

    return (
      <ProposalCardView
        proposal={proposal}
        href={href}
        onTitleClick={openInSheet(proposal.profileId)}
        selected={isVotedFor}
        headerBadge={null}
        className={className}
        aside={
          isVotedFor ? (
            <VoteCheckbox
              ranked={isBallotRanked}
              checked
              disabled
              rank={votedRank}
              aria-label={
                votedRank === undefined
                  ? t('decisions.proposals.selectedProposalLabel')
                  : t('decisions.proposals.votedRankedProposalLabel', {
                      rank: votedRank,
                    })
              }
            />
          ) : undefined
        }
      />
    );
  }

  // Active voting view: the whole card is a selection toggle.
  const rank = ranked
    ? getBallotRank({ ballotIds: selectedIds, id: proposal.id })
    : undefined;
  const isUnaffordable = isOverBudget(proposal);
  let toggleLabel = t('decisions.proposals.selectProposalLabel');
  if (rank !== undefined) {
    toggleLabel = t('decisions.proposals.deselectRankedProposalLabel', {
      rank,
    });
  } else if (isSelected) {
    toggleLabel = t('decisions.proposals.deselectProposalLabel');
  }

  const card = (
    <ProposalCardView
      proposal={proposal}
      selected={isSelected}
      headerBadge={null}
      showTranslateLink={false}
      role="button"
      aria-pressed={isSelected}
      aria-disabled={isUnaffordable || undefined}
      aria-label={toggleLabel}
      onClick={() => toggleProposal(proposal)}
      className={cn(
        isUnaffordable ? 'cursor-default opacity-50' : 'cursor-pointer',
        className,
      )}
      aside={
        showMenu || showCheckbox ? (
          <div className="flex items-center gap-2">
            {showMenu && (
              <div onClick={(e) => e.stopPropagation()}>
                <ProposalCardMenu
                  proposal={proposal}
                  canManage={canManageProposals}
                />
              </div>
            )}
            {showCheckbox && (
              <div onClick={(e) => e.stopPropagation()}>
                <VoteCheckbox
                  ranked={ranked}
                  checked={isSelected}
                  // Not `disabled`: a press still explains the budget.
                  aria-disabled={isUnaffordable || undefined}
                  rank={rank}
                  onCheckedChange={() => {
                    toggleProposal(proposal);
                  }}
                  aria-label={toggleLabel}
                />
              </div>
            )}
          </div>
        ) : undefined
      }
      actions={
        <ReadProposalAction
          href={href}
          onClick={openInSheet(proposal.profileId)}
        />
      }
    />
  );

  if (!isUnaffordable || !overBudgetHint) {
    return card;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={card} />
      <TooltipContent>{overBudgetHint}</TooltipContent>
    </Tooltip>
  );
};

/** Opens the sheet on the voting-phase cards, whose titles are not links. */
const ReadProposalAction = ({
  href,
  onClick,
}: {
  href: string;
  onClick: ComponentProps<typeof ButtonLink>['onClick'];
}) => {
  const t = useTranslations();

  return (
    <ButtonLink
      href={href}
      onClick={(event) => {
        // The card behind is the ballot toggle; reading must not vote.
        event.stopPropagation();
        onClick?.(event);
      }}
      variant="outline"
      className="w-full"
    >
      {t('decisions.proposals.readFullProposalAction')}
    </ButtonLink>
  );
};
