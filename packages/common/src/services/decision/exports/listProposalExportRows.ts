import { getSourcesByDevelopedProposal } from '../getSourcesByDevelopedProposal';
import { listProposals } from '../listProposals';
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
  const sourceIds = [
    ...new Set(
      [...sourcesByProposalId.values()].flat().map((source) => source.id),
    ),
  ];

  const proposalIds = [
    ...new Set([...proposals.map((proposal) => proposal.id), ...sourceIds]),
  ];
  const [reviewAnswers, reviewedProposalIds, sourceProposals] =
    await Promise.all([
      listReviewAnswersForExport({
        processInstanceId,
        proposalIds,
        reviewFields,
      }),
      listReviewedProposalIdsForExport({ processInstanceId, proposalIds }),
      listSourceProposals({ processInstanceId, sourceIds }),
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
      // A source merged into another proposal is left out of every proposal
      // list, so the full read does not return it.
      sources: (sourcesByProposalId.get(proposal.id) ?? []).flatMap(
        (source) => {
          const sourceProposal = sourceProposals.get(source.id);
          if (!sourceProposal) {
            return [];
          }
          return [
            {
              proposal: sourceProposal,
              reviews: getReviews(source.id),
              hasSubmittedReview: reviewedProposalIds.has(source.id),
            },
          ];
        },
      ),
    })),
  };
};

// Reads by id, so a source from an earlier phase is included.
async function listSourceProposals({
  processInstanceId,
  sourceIds,
}: {
  processInstanceId: string;
  sourceIds: string[];
}): Promise<Map<string, ProposalForExport>> {
  if (sourceIds.length === 0) {
    return new Map();
  }
  const { items } = await listProposals({
    input: {
      processInstanceId,
      proposalIds: sourceIds,
      limit: sourceIds.length,
      skipAccessCheck: true,
      includeDocumentContent: true,
    },
    user: undefined,
  });
  return new Map(items.map((proposal) => [proposal.id, proposal]));
}
