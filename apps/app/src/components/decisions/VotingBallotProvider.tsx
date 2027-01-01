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
  type VoterEnrolmentState,
  getEnrolledTerm,
  isOutsideEnrolledTerm,
} from './voterEnrolment/enrolledTerm';

interface VotingBallot {
  canManageProposals: boolean;
  /** The voter has voted or may not vote (yet): the cards show the ballot as cast. */
  isReadOnly: boolean;
  hasBottomBar: boolean;
  ranked: boolean;
  /** A submitted ballot keeps its ranks after the ranked phase closes. */
  isBallotRanked: boolean;
  votedProposalIds: string[];
  selectedIds: string[];
  /**
   * Why a proposal cannot be picked: outside the voter's category, or over
   * budget. Shown on hover over its card, and when it is pressed.
   */
  getUnselectableHint: (proposal: Proposal) => string | undefined;
  toggleProposal: (proposal: Proposal) => void;
}

interface VotingBallotProviderProps {
  instanceId: string;
  permissions?: DecisionAccess | null;
  votedProposalIds?: string[];
  /** A floating control that must stay clear of the submit bar, such as the mobile view switch. */
  aboveBar?: ReactNode;
  /** Absent when the phase asks no one to enrol. */
  voterEnrolment?: VoterEnrolmentState;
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
  voterEnrolment,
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

  // Determine voting state
  const hasVoted = voteStatus?.hasVoted || false;
  const enrolmentGate =
    canVote && !hasVoted && voterEnrolment?.rule ? voterEnrolment : null;
  const needsEnrolment =
    enrolmentGate !== null && enrolmentGate.enrolment?.step !== 'enrolled';
  // `submitVote` refuses a pick outside the voter's term, so the ballot does too.
  const enrolledTerm = enrolmentGate ? getEnrolledTerm(enrolmentGate) : null;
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

  // Category first: it never changes with the picks.
  const getUnselectableHint = (proposal: Proposal) => {
    if (isOutsideEnrolledTerm({ proposal, term: enrolledTerm })) {
      return outsideCategoryHint;
    }
    return isOverBudget(proposal) ? overBudgetHint : undefined;
  };

  const toggleProposal = (proposal: Proposal) => {
    // The ballot limits are unknown until the voting status loads.
    if (!votingConfiguration) {
      return;
    }

    const unselectableHint = getUnselectableHint(proposal);
    if (unselectableHint) {
      toast.info(unselectableHint);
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
        getUnselectableHint,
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

      {enrolmentGate && (
        <VoterEnrolmentGate
          instanceId={instanceId}
          needsEnrolment={needsEnrolment}
          aboveBar={aboveBar}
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
