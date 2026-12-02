import { getSourcesByDevelopedProposal } from '../getSourcesByDevelopedProposal';
import type { ProposalExportReviewField } from '../schemas/proposalExportReviewFields';
import type {
  ProposalExportRow,
  ProposalForExport,
} from './generateProposalsCsv';
import {
  type ReviewPhaseForExport,
  listReviewAnswersForExport,
} from './listReviewAnswersForExport';
import { listReviewedProposalIdsForExport } from './listReviewedProposalIdsForExport';

/**
 * The export row of each listed proposal: its own submitted reviews and its
 * sources, each source with its own submitted reviews.
 */
export const listProposalExportRows = async ({
  processInstanceId,
  proposals,
  reviewFields,
}: {
  processInstanceId: string;
  proposals: ProposalForExport[];
  /** Rubric fields to export; one that no rubric has is ignored. Absent: every field. Empty: reads no review answers. */
  reviewFields?: readonly ProposalExportReviewField[];
}): Promise<{
  rows: ProposalExportRow[];
  reviewPhases: ReviewPhaseForExport[];
  includePhasesWithoutReviews: boolean;
}> => {
  const sourcesByProposalId = await getSourcesByDevelopedProposal({
    processInstanceId,
    developedProposalIds: proposals.map((proposal) => proposal.id),
  });

  const proposalIds = [
    ...new Set(
      proposals.flatMap((proposal) => [
        proposal.id,
        ...(sourcesByProposalId.get(proposal.id) ?? []).map(
          (source) => source.id,
        ),
      ]),
    ),
  ];
  const [reviewAnswers, reviewedProposalIds] = await Promise.all([
    listReviewAnswersForExport({
      processInstanceId,
      proposalIds,
      reviewFields,
    }),
    listReviewedProposalIdsForExport({ processInstanceId, proposalIds }),
  ]);

  const getReviews = (proposalId: string) =>
    reviewAnswers.reviewsByProposalId.get(proposalId) ?? [];

  return {
    reviewPhases: reviewAnswers.phases,
    includePhasesWithoutReviews: reviewAnswers.includePhasesWithoutReviews,
    rows: proposals.map((proposal) => ({
      proposal,
      reviews: getReviews(proposal.id),
      hasSubmittedReview: reviewedProposalIds.has(proposal.id),
      sources: (sourcesByProposalId.get(proposal.id) ?? []).map((source) => ({
        id: source.id,
        profileId: source.profileId,
        reviews: getReviews(source.id),
        hasSubmittedReview: reviewedProposalIds.has(source.id),
      })),
    })),
  };
};
