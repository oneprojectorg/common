'use client';

import { type Proposal, isVotingEligible } from '@op/common/client';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { cn } from '@op/sense/lib/utils';

import { useTranslations } from '@/lib/i18n';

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
  const openProposal = useOpenProposalInSheet()(proposal.profileId);
  const {
    canManageProposals,
    isReadOnly,
    ranked,
    isBallotRanked,
    votedProposalIds,
    selectedIds,
    overBudgetHint,
    isOverBudget,
    outsideCategoryHint,
    isOutsideCategory,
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
        href={href}
        onTitleClick={openProposal}
        className={className}
        aside={
          showMenu ? (
            <ProposalCardMenu
              proposal={proposal}
              canManage={canManageProposals}
            />
          ) : undefined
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
        onTitleClick={openProposal}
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
  // A press still explains why: the ballot says which. The category comes
  // first, since it never changes with the picks.
  const unselectableHint = isOutsideCategory(proposal)
    ? outsideCategoryHint
    : isOverBudget(proposal)
      ? overBudgetHint
      : undefined;
  const isUnselectable = unselectableHint !== undefined;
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
      href={href}
      titleHitArea="title"
      onTitleClick={(event) => {
        // The card behind is the ballot toggle; reading must not vote.
        event.stopPropagation();
        openProposal?.(event);
      }}
      selected={isSelected}
      headerBadge={null}
      showTranslateLink={false}
      role="button"
      aria-pressed={isSelected}
      aria-disabled={isUnselectable || undefined}
      aria-label={toggleLabel}
      onClick={() => toggleProposal(proposal)}
      className={cn(
        isUnselectable
          ? 'cursor-default opacity-50 hover:shadow-none'
          : 'cursor-pointer',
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
                  aria-disabled={isUnselectable || undefined}
                  className={
                    isUnselectable
                      ? 'opacity-0 focus-visible:opacity-100'
                      : undefined
                  }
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
    />
  );

  if (!unselectableHint) {
    return card;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={card} />
      <TooltipContent>{unselectableHint}</TooltipContent>
    </Tooltip>
  );
};
