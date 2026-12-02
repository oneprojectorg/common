import { getSourcesByDevelopedProposal } from '../getSourcesByDevelopedProposal';
import { listProposals } from '../listProposals';
import type { ProposalExportReviewField } from '../schemas/proposalExportReviewFields';
import { EXPORT_PAGE_SIZE } from './constants';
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
  includeSources,
}: {
  processInstanceId: string;
  proposals: ProposalForExport[];
  /** Rubric fields to export; one that no rubric has is ignored. Absent: every field. Empty: reads no review answers. */
  reviewFields?: readonly ProposalExportReviewField[];
  /** Read each source as a full proposal. Absent: sources carry only their ids. */
  includeSources?: boolean;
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
      includeSources
        ? listSourceProposals({ processInstanceId, sourceIds })
        : undefined,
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
      sources: (sourcesByProposalId.get(proposal.id) ?? [])
        // A source merged into another proposal is left out of every proposal
        // list, so the full read does not return it.
        .filter((source) => !sourceProposals || sourceProposals.has(source.id))
        .map((source) => ({
          id: source.id,
          profileId: source.profileId,
          proposal: sourceProposals?.get(source.id),
          reviews: getReviews(source.id),
          hasSubmittedReview: reviewedProposalIds.has(source.id),
        })),
    })),
  };
};

/**
 * The sources as full proposals, keyed by id. Reads by id, so a source from an
 * earlier phase is included.
 */
async function listSourceProposals({
  processInstanceId,
  sourceIds,
}: {
  processInstanceId: string;
  sourceIds: string[];
}): Promise<Map<string, ProposalForExport>> {
  const sourceProposals = new Map<string, ProposalForExport>();
  for (let start = 0; start < sourceIds.length; start += EXPORT_PAGE_SIZE) {
    const page = await listProposals({
      input: {
        processInstanceId,
        proposalIds: sourceIds.slice(start, start + EXPORT_PAGE_SIZE),
        limit: EXPORT_PAGE_SIZE,
        skipAccessCheck: true,
        includeDocumentContent: true,
      },
      user: undefined,
    });
    for (const proposal of page.items) {
      sourceProposals.set(proposal.id, proposal);
    }
  }
  return sourceProposals;
}
