import type { ProposalReviewRequestState } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { getProcessMembershipIndex } from './getProcessMembershipIndex';
import { encodeProposalAuthor } from './proposalAuthor';
import {
  loadProposalForReviewRead,
  proposalWithRevisionRequestsConfig,
} from './reviewHelpers';

/**
 * Proposal-scoped: revision requests on a single proposal. Visible to the
 * proposal author, decision admins, and any user with the REVIEW capability
 * on the instance. Other instance participants (voters, plain members with
 * READ) are rejected — revision feedback is reviewer-scoped.
 *
 * For the author's cross-proposal inbox, use listProposalsRevisionRequests.
 *
 * `phaseId` narrows to one phase's assignments — pass the current phase on any
 * screen offering a resubmission, since that is what the submit will answer.
 */
export async function listProposalRevisionRequests({
  phaseId,
  proposalId,
  states,
  user,
}: {
  phaseId?: string;
  proposalId: string;
  states?: ProposalReviewRequestState[];
  user: User;
}) {
  const { proposal: rawProposal } = await loadProposalForReviewRead({
    proposalId,
    subject: 'revision requests',
    user,
    with: proposalWithRevisionRequestsConfig(states, phaseId),
  });

  // Reviewers and admins read this too, so the author's per-process anonymity
  // choice must be folded in — the raw row carries the real profile.
  const authorMemberships = await getProcessMembershipIndex({
    instanceProfileId: rawProposal.processInstance.profile?.id,
    authors: [rawProposal.submittedBy],
  });
  const proposal = {
    ...rawProposal,
    submittedBy: rawProposal.submittedBy
      ? encodeProposalAuthor(rawProposal.submittedBy, authorMemberships)
      : rawProposal.submittedBy,
  };

  const decisionProfileSlug = proposal.processInstance.profile?.slug ?? '';

  const revisionRequests = proposal.reviewAssignments.flatMap((assignment) =>
    assignment.requests.map((request) => ({
      revisionRequest: request,
      proposal,
      decisionProfileSlug,
    })),
  );

  return {
    items: revisionRequests,
    processInstanceId: proposal.processInstanceId,
  };
}
