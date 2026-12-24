'use client';

import { useUser } from '@/utils/UserProvider';
import { isolateBidi } from '@/utils/isolateBidi';
import { trpc } from '@op/api/client';
import type { DecisionAccess } from '@op/api/encoders';
import type { Proposal } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import { Dialog, DialogContent, DialogTrigger } from '@op/sense/Dialog';
import {
  FooterBar,
  FooterBarCenter,
  FooterBarEnd,
  FooterBarStart,
} from '@op/sense/FooterBar';
import { toast } from '@op/sense/Toast';
import { type ReactNode, createContext, useContext, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { BallotBottomBar } from './BallotBottomBar';
import { BallotBudgetMeter } from './BallotBudgetMeter';
import { BallotPopover } from './BallotPopover';
import { VoteSubmissionModal } from './VoteSubmissionModal';
import { VoteSuccessModal } from './VoteSuccessModal';
import { VotingIntroDialog } from './VotingIntroDialog';
import {
  canAffordProposal,
  formatBallotAmount,
  getBallotBudget,
  getBallotRemaining,
} from './ballot';
import {
  CustomFormModal,
  type CustomFormValues,
} from './proposalEditor/CustomFormModal';
import { VoterEnrolmentGate } from './voterEnrolment/VoterEnrolmentGate';
import {
  getEnrolledTerm,
  isOutsideEnrolledTerm,
} from './voterEnrolment/enrolledTerm';
import { useVoterEnrolmentStatus } from './voterEnrolment/useVoterEnrolmentStatus';

interface VotingBallot {
  canManageProposals: boolean;
  /** The voter has voted or may not vote (yet): the cards show the ballot as cast. */
  isReadOnly: boolean;
  /** A bar is fixed to the bottom of the screen: the submit bar or the register bar. */
  hasBottomBar: boolean;
  ranked: boolean;
  /** A submitted ballot keeps its ranks after the ranked phase closes. */
  isBallotRanked: boolean;
  votedProposalIds: string[];
  selectedIds: string[];
  /** Shown on hover over an unaffordable card, and when one is pressed. */
  overBudgetHint?: string;
  isOverBudget: (proposal: Proposal) => boolean;
  /** Shown on a card outside the voter's category, and when one is pressed. */
  outsideCategoryHint?: string;
  isOutsideCategory: (proposal: Proposal) => boolean;
  toggleProposal: (proposal: Proposal) => void;
}

interface VotingBallotProviderProps {
  instanceId: string;
  permissions?: DecisionAccess | null;
  votedProposalIds?: string[];
  /** A floating control that must stay clear of the submit bar, such as the mobile view switch. */
  aboveBar?: ReactNode;
  children: ReactNode;
}

const VotingBallotContext = createContext<VotingBallot | null>(null);

/**
 * Holds the ballot above the proposal views, so every view votes on the same
 * selection and switching view keeps it. Renders the submit bar and the
 * dialogs around a vote.
 */
export const VotingBallotProvider = ({
  instanceId,
  permissions,
  votedProposalIds = [],
  aboveBar,
  children,
}: VotingBallotProviderProps) => {
  const canVote = permissions?.vote ?? false;
  const canManageProposals = permissions?.admin ?? false;
  const [selectedProposals, setSelectedProposals] = useState<Proposal[]>([]);
  const [isVoteReviewOpen, setIsVoteReviewOpen] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showPhaseFormModal, setShowPhaseFormModal] = useState(false);
  const t = useTranslations();

  const numSelected = selectedProposals.length;

  // Get voting status for this user and process
  const { data: voteStatus } = trpc.decision.getVotingStatus.useQuery({
    processInstanceId: instanceId,
  });

  // Instance context for resolving the current phase's optional custom form.
  const { data: instance } = trpc.decision.getInstance.useQuery({ instanceId });
  const decisionProfileId = instance?.profileId ?? undefined;
  const currentPhaseId = instance?.currentStateId ?? undefined;
  const initialPhaseId = instance?.instanceData?.phases?.[0]?.phaseId;

  // A form tagged for the current (voting) phase, attached to the decision
  // profile — same lookup the proposal editor uses, scoped by phase.
  const { data: phaseForm } = trpc.customForm.getForProfile.useQuery(
    {
      profileId: decisionProfileId ?? '',
      phaseId: currentPhaseId,
      initialPhaseId,
    },
    { enabled: Boolean(decisionProfileId) && Boolean(currentPhaseId) },
  );

  const { user } = useUser();
  const voterProfileId = user?.profileId;

  const submitPhaseFormMutation = trpc.customForm.submit.useMutation();

  const utils = trpc.useUtils();

  // A phase can ask voters to register before they vote. Until the viewer
  // has, the ballot is read-only and the register bar stands in for the
  // submit bar. A visitor without an account holds the vote through the
  // decision's Public role, and registering starts with making one.
  const enrolmentStatus = useVoterEnrolmentStatus(instanceId);

  // Determine voting state
  const hasVoted = voteStatus?.hasVoted || false;
  const hasEnrolmentGate =
    canVote && !hasVoted && enrolmentStatus.rule !== null;
  const needsEnrolment = hasEnrolmentGate && enrolmentStatus.needsEnrolment;
  // The server refuses a ballot with a pick outside the voter's term
  // (`submitVote`), so the ballot refuses the pick first.
  const enrolledTerm = hasEnrolmentGate
    ? getEnrolledTerm(enrolmentStatus)
    : null;
  const isReadOnly = hasVoted || !canVote || needsEnrolment;
  const votingConfiguration = voteStatus?.votingConfiguration;
  const maxVotesPerMember = votingConfiguration?.maxVotesPerMember;
  const ranked = votingConfiguration?.ranked ?? false;
  const isBallotRanked = voteStatus?.voteSubmission?.ranked ?? false;
  const budget = votingConfiguration
    ? getBallotBudget(votingConfiguration)
    : undefined;

  const selectedIds = selectedProposals.map(({ id }) => id);
  const remaining = budget
    ? getBallotRemaining({ proposals: selectedProposals, budget })
    : 0;

  const overBudgetHint = budget
    ? t('decisions.proposals.overBudgetHint', {
        remaining: formatBallotAmount({ amount: remaining, unit: budget.unit }),
      })
    : undefined;

  const isOverBudget = (proposal: Proposal) =>
    !!budget &&
    !selectedIds.includes(proposal.id) &&
    !canAffordProposal({ proposal, remaining, budget });

  const outsideCategoryHint = enrolledTerm
    ? t('decisions.proposals.outsideCategoryHint', {
        term: isolateBidi(enrolledTerm.label),
      })
    : undefined;

  const isOutsideCategory = (proposal: Proposal) =>
    isOutsideEnrolledTerm({ proposal, term: enrolledTerm });

  const toggleProposal = (proposal: Proposal) => {
    // The ballot limits are unknown until the voting status loads.
    if (!votingConfiguration) {
      return;
    }

    if (outsideCategoryHint && isOutsideCategory(proposal)) {
      toast.info(outsideCategoryHint);
      return;
    }

    if (overBudgetHint && isOverBudget(proposal)) {
      toast.info(overBudgetHint);
      return;
    }

    setSelectedProposals((prev) => {
      const isSelected = prev.some(({ id }) => id === proposal.id);

      if (isSelected) {
        return prev.filter(({ id }) => id !== proposal.id);
      }
      if (maxVotesPerMember === undefined || prev.length < maxVotesPerMember) {
        return [...prev, proposal];
      }
      return prev;
    });
  };

  // Handle successful vote submission
  const handleVoteSuccess = () => {
    // Closed from here rather than by a `DialogClose` inside it, because the
    // close fires from a mutation callback, not a click.
    setIsVoteReviewOpen(false);
    setSelectedProposals([]);
    utils.decision.getVotingStatus.invalidate({
      processInstanceId: instanceId,
    });
    // When the voting phase has a custom form, collect it before the success
    // confirmation; otherwise show the confirmation directly.
    if (phaseForm && voterProfileId) {
      setShowPhaseFormModal(true);
    } else {
      setShowSuccessModal(true);
    }
  };

  // Store the post-vote form submission (attached to the voter's own profile),
  // then continue to the success confirmation.
  const handlePhaseFormSubmit = async (values: CustomFormValues) => {
    if (!phaseForm || !voterProfileId) {
      return;
    }
    try {
      await submitPhaseFormMutation.mutateAsync({
        customFormId: phaseForm.id,
        profileId: voterProfileId,
        data: values,
      });
    } catch (error) {
      logger.error('Failed to submit phase form', {
        error,
        context: 'VotingBallotProvider.handlePhaseFormSubmit',
      });
      toast.error(t('decisions.proposals.submitFormError'));
      return; // Keep the modal open so the user can retry.
    }
    setShowPhaseFormModal(false);
    setShowSuccessModal(true);
  };

  // The form is optional — dismissing it still confirms the vote.
  const handlePhaseFormOpenChange = (open: boolean) => {
    if (submitPhaseFormMutation.isPending) {
      return;
    }
    setShowPhaseFormModal(open);
    if (!open) {
      setShowSuccessModal(true);
    }
  };

  // The ballot trigger carries its own icon and weight, so no accent there.
  const highlight = (chunks: ReactNode) =>
    ranked ? chunks : <span className="text-primary">{chunks}</span>;
  const selectionCount =
    maxVotesPerMember !== undefined
      ? t.rich('decisions.proposals.selectedProposalsOfMaxCount', {
          numSelected,
          max: maxVotesPerMember,
          highlight,
        })
      : t.rich('decisions.proposals.selectedProposalsCount', {
          numSelected,
          highlight,
        });

  return (
    <VotingBallotContext
      value={{
        canManageProposals,
        isReadOnly,
        hasBottomBar: !isReadOnly || needsEnrolment,
        ranked,
        isBallotRanked,
        votedProposalIds,
        selectedIds,
        overBudgetHint,
        isOverBudget,
        outsideCategoryHint,
        isOutsideCategory,
        toggleProposal,
      }}
    >
      {children}

      {needsEnrolment ? null : isReadOnly ? (
        aboveBar
      ) : (
        <BallotBottomBar aboveBar={aboveBar}>
          <FooterBar
            position="static"
            // On mobile the bar wraps: count and submit share a row, the budget
            // meter takes the next.
            className="bg-muted/95 max-md:*:flex-wrap max-md:*:gap-x-3 max-md:*:gap-y-2.5 max-md:*:px-4 max-md:*:py-3"
          >
            <FooterBarStart className="max-md:min-w-0 max-md:flex-1 max-md:shrink">
              {ranked ? (
                <BallotPopover
                  ballot={selectedProposals}
                  budget={budget}
                  onBallotChange={setSelectedProposals}
                >
                  {selectionCount}
                </BallotPopover>
              ) : (
                <span className="text-base max-md:text-sm">
                  {selectionCount}
                </span>
              )}
            </FooterBarStart>
            <FooterBarCenter
              className={
                budget ? 'max-md:order-3 max-md:basis-full' : 'max-md:hidden'
              }
            >
              {budget && (
                <BallotBudgetMeter
                  ballot={selectedProposals}
                  budget={budget}
                  className="max-w-xl"
                />
              )}
            </FooterBarCenter>
            <FooterBarEnd>
              <Dialog
                open={isVoteReviewOpen}
                onOpenChange={setIsVoteReviewOpen}
              >
                <DialogTrigger
                  render={
                    <Button
                      disabled={numSelected === 0}
                      variant="default"
                      className="max-md:h-10 max-md:px-3.5 max-md:text-sm"
                    >
                      {t('decisions.proposals.submitVotesAction')}
                    </Button>
                  }
                />
                <DialogContent className="sm:max-w-xl">
                  <VoteSubmissionModal
                    selectedProposals={selectedProposals}
                    ranked={ranked}
                    budget={budget}
                    instanceId={instanceId}
                    onSuccess={handleVoteSuccess}
                  />
                </DialogContent>
              </Dialog>
            </FooterBarEnd>
          </FooterBar>
        </BallotBottomBar>
      )}

      {hasEnrolmentGate && (
        <VoterEnrolmentGate
          instanceId={instanceId}
          showBar={needsEnrolment}
          aboveBar={needsEnrolment ? aboveBar : undefined}
        />
      )}

      {!isReadOnly && (
        <VotingIntroDialog
          instanceId={instanceId}
          ranked={ranked}
          budget={budget}
        />
      )}

      {phaseForm && (
        <CustomFormModal
          isOpen={showPhaseFormModal}
          customFormId={phaseForm.id}
          schema={phaseForm.schema}
          isSubmitting={submitPhaseFormMutation.isPending}
          onSubmit={handlePhaseFormSubmit}
          onOpenChange={handlePhaseFormOpenChange}
        />
      )}

      <VoteSuccessModal
        isOpen={showSuccessModal}
        onClose={() => setShowSuccessModal(false)}
        instanceId={instanceId}
      />
    </VotingBallotContext>
  );
};

export const useVotingBallot = (): VotingBallot => {
  const ballot = useContext(VotingBallotContext);

  if (!ballot) {
    throw new Error('useVotingBallot must be used in a VotingBallotProvider');
  }

  return ballot;
};

/** Room under the last card for the fixed bottom bar, taller once it wraps. */
export const VotingBallotBarSpacer = () => {
  const { hasBottomBar } = useVotingBallot();

  return hasBottomBar ? <div aria-hidden className="h-16 md:h-8" /> : null;
};
