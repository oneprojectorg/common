import { db } from '@op/db/client';
import { ProposalReviewState } from '@op/db/schema';
import type { ProposalExportReviewField } from '@op/events';
import { z } from 'zod';

import { NotFoundError } from '../../../utils';
import { getProposalTemplateFieldOrder } from '../getProposalTemplateFieldOrder';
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
  /** The requested fields this phase's rubric has, in rubric field order. */
  fieldKeys: string[];
}

export interface SubmittedReviewAnswers {
  phaseId: string;
  answers: RubricReviewData['answers'];
}

export interface ReviewAnswersForExport {
  /** Every phase whose rubric has a requested field, in phase order. */
  phases: ReviewPhaseForExport[];
  /** The submitted review answers of each listed proposal. A proposal without one has no key. */
  reviewsByProposalId: Map<string, SubmittedReviewAnswers[]>;
}

const instanceRubricSchema = z.object({
  rubricTemplate: rubricTemplateSchema.nullish(),
});

/**
 * The submitted review answers for the requested rubric fields of the listed
 * proposals, read in bulk.
 */
export const listReviewAnswersForExport = async ({
  processInstanceId,
  proposalIds,
  reviewFields,
}: {
  processInstanceId: string;
  proposalIds: readonly string[];
  /** Rubric fields to export; one that no rubric has is ignored. Absent: every field. Empty: reads nothing. */
  reviewFields?: readonly ProposalExportReviewField[];
}): Promise<ReviewAnswersForExport> => {
  if (reviewFields?.length === 0) {
    return { phases: [], reviewsByProposalId: new Map() };
  }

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
    if (!phaseRubricTemplate) {
      return [];
    }
    const fieldKeys = getProposalTemplateFieldOrder(
      phaseRubricTemplate,
    ).all.filter(
      (fieldKey) =>
        !reviewFields ||
        reviewFields.some(
          (field) =>
            field.key === fieldKey &&
            (field.phaseId === undefined || field.phaseId === phase.phaseId),
        ),
    );
    if (fieldKeys.length === 0) {
      return [];
    }
    return [
      {
        phaseId: phase.phaseId,
        name: phase.name || phase.phaseId,
        rubricTemplate: phaseRubricTemplate,
        fieldKeys,
      },
    ];
  });

  if (rubricPhases.length === 0) {
    return { phases: [], reviewsByProposalId: new Map() };
  }

  const reviewsByProposalId = new Map<string, SubmittedReviewAnswers[]>();

  for (
    let start = 0;
    start < proposalIds.length;
    start += EXPORT_REVIEW_QUERY_CHUNK_SIZE
  ) {
    const rows = await db.query.proposalReviews.findMany({
      where: {
        state: ProposalReviewState.SUBMITTED,
        assignment: {
          processInstanceId,
          phaseId: { in: rubricPhases.map((phase) => phase.phaseId) },
          proposalId: {
            in: proposalIds.slice(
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
      const reviews = reviewsByProposalId.get(row.assignment.proposalId) ?? [];
      reviews.push({
        phaseId: row.assignment.phaseId,
        answers: rubricReviewDataSchema.parse(row.reviewData).answers,
      });
      reviewsByProposalId.set(row.assignment.proposalId, reviews);
    }
  }

  return { phases: rubricPhases, reviewsByProposalId };
};
