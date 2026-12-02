import { db } from '@op/db/client';
import { ProposalReviewState } from '@op/db/schema';
import { z } from 'zod';

import { NotFoundError } from '../../../utils';
import { getPhases } from '../instancePhases';
import {
  type RubricReviewData,
  rubricReviewDataSchema,
  rubricTemplateSchema,
} from '../schemas/reviews';
import type { RubricTemplateSchema } from '../types';
import { getPhaseRubricTemplate } from '../utils/phaseTemplates';
import { EXPORT_REVIEW_QUERY_CHUNK_SIZE } from './constants';

export interface ReviewPhaseForExport {
  phaseId: string;
  name: string;
  rubricTemplate: RubricTemplateSchema;
}

export interface SubmittedReviewAnswers {
  phaseId: string;
  answers: RubricReviewData['answers'];
}

export interface ReviewAnswersForExport {
  /** Every phase with a rubric in effect, in phase order. */
  phases: ReviewPhaseForExport[];
  /** The submitted review answers that count for each exported proposal. */
  reviewsByProposalId: Map<string, SubmittedReviewAnswers[]>;
}

const instanceRubricSchema = z.object({
  rubricTemplate: rubricTemplateSchema.nullish(),
});

/**
 * The submitted review answers for an export, read in bulk. Each exported
 * proposal gets the reviews of every proposal id listed for it, so a proposal
 * can carry the reviews of other proposals.
 */
export const listReviewAnswersForExport = async ({
  processInstanceId,
  reviewedProposalIdsByProposalId,
}: {
  processInstanceId: string;
  /** For each exported proposal id, the proposal ids whose reviews count for it. */
  reviewedProposalIdsByProposalId: ReadonlyMap<string, readonly string[]>;
}): Promise<ReviewAnswersForExport> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { id: true, instanceData: true },
  });
  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const { rubricTemplate } = instanceRubricSchema.parse(instance.instanceData);
  const phases = await getPhases({ instance });

  const rubricPhases = phases.flatMap((phase): ReviewPhaseForExport[] => {
    const phaseRubricTemplate = getPhaseRubricTemplate(
      { rubricTemplate: rubricTemplate ?? undefined, phases },
      phase.phaseId,
    );
    return phaseRubricTemplate
      ? [
          {
            phaseId: phase.phaseId,
            name: phase.name || phase.phaseId,
            rubricTemplate: phaseRubricTemplate,
          },
        ]
      : [];
  });

  if (rubricPhases.length === 0) {
    return { phases: [], reviewsByProposalId: new Map() };
  }

  const reviewedProposalIds = [
    ...new Set([...reviewedProposalIdsByProposalId.values()].flat()),
  ];
  const reviewsByReviewedProposalId = new Map<
    string,
    SubmittedReviewAnswers[]
  >();

  for (
    let start = 0;
    start < reviewedProposalIds.length;
    start += EXPORT_REVIEW_QUERY_CHUNK_SIZE
  ) {
    const rows = await db.query.proposalReviews.findMany({
      where: {
        state: ProposalReviewState.SUBMITTED,
        assignment: {
          processInstanceId,
          proposalId: {
            in: reviewedProposalIds.slice(
              start,
              start + EXPORT_REVIEW_QUERY_CHUNK_SIZE,
            ),
          },
        },
      },
      columns: { reviewData: true },
      with: { assignment: { columns: { proposalId: true, phaseId: true } } },
    });

    for (const row of rows) {
      const reviews =
        reviewsByReviewedProposalId.get(row.assignment.proposalId) ?? [];
      reviews.push({
        phaseId: row.assignment.phaseId,
        answers: rubricReviewDataSchema.parse(row.reviewData).answers,
      });
      reviewsByReviewedProposalId.set(row.assignment.proposalId, reviews);
    }
  }

  return {
    phases: rubricPhases,
    reviewsByProposalId: new Map(
      [...reviewedProposalIdsByProposalId].map(([proposalId, ids]) => [
        proposalId,
        ids.flatMap((id) => reviewsByReviewedProposalId.get(id) ?? []),
      ]),
    ),
  };
};
