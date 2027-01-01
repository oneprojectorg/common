import { db } from '@op/db/client';
import { ProposalReviewState } from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../../utils';
import { getFormSchemaFieldOrder } from '../getFormSchemaFieldOrder';
import {
  type ReviewFormPhase,
  getReviewFormPhases,
} from '../getReviewFormPhases';
import { getReviewerRedactor } from '../reviewerPseudonyms';
import type { ProposalExportReviewField } from '../schemas/proposalExportReviewFields';
import {
  type RubricReviewData,
  rubricReviewDataSchema,
} from '../schemas/reviews';

export interface ReviewPhaseForExport extends ReviewFormPhase {
  /** The requested fields this phase's rubric has, in rubric field order. */
  fieldKeys: string[];
}

export interface SubmittedReviewAnswers {
  phaseId: string;
  answers: RubricReviewData['answers'];
  reviewerName: string;
  reviewerParticipantNumber: number | null;
  /** ISO time the review was submitted. */
  submittedAt: string;
}

interface ReviewAnswersForExport {
  /** Every phase whose rubric has a requested field, in phase order. */
  phases: ReviewPhaseForExport[];
  /** True when the caller named the fields, so each phase gets its columns even without a submitted review. */
  includePhasesWithoutReviews: boolean;
  /** The submitted review answers of each listed proposal. A proposal without one has no key. */
  reviewsByProposalId: Map<string, SubmittedReviewAnswers[]>;
}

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
  proposalIds: string[];
  /** Rubric fields to export; one that no rubric has is ignored. Absent: every field. Empty: reads nothing. */
  reviewFields?: readonly ProposalExportReviewField[];
}): Promise<ReviewAnswersForExport> => {
  const includePhasesWithoutReviews = reviewFields !== undefined;
  if (reviewFields?.length === 0) {
    return {
      phases: [],
      includePhasesWithoutReviews,
      reviewsByProposalId: new Map(),
    };
  }

  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { id: true, profileId: true, instanceData: true },
  });
  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const reviewFormPhases = await getReviewFormPhases({ instance });

  const rubricPhases = reviewFormPhases.flatMap(
    (phase): ReviewPhaseForExport[] => {
      const fieldKeys = getFormSchemaFieldOrder(
        phase.reviewFormSchema,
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
      return [{ ...phase, fieldKeys }];
    },
  );

  if (rubricPhases.length === 0) {
    return {
      phases: [],
      includePhasesWithoutReviews,
      reviewsByProposalId: new Map(),
    };
  }

  const rows = await db.query.proposalReviews.findMany({
    where: {
      state: ProposalReviewState.SUBMITTED,
      assignment: {
        processInstanceId,
        phaseId: { in: rubricPhases.map((phase) => phase.phaseId) },
        proposalId: { in: proposalIds },
      },
    },
    columns: { id: true, reviewData: true, submittedAt: true },
    with: {
      assignment: {
        columns: { proposalId: true, phaseId: true },
        with: { reviewer: { columns: { id: true, name: true } } },
      },
    },
    orderBy: { submittedAt: 'asc', id: 'asc' },
  });

  const redactor = await getReviewerRedactor(
    instance.profileId,
    rows.map((row) => row.assignment.reviewer.id),
  );
  const reviewsByProposalId = new Map<string, SubmittedReviewAnswers[]>();
  for (const row of rows) {
    if (!row.submittedAt) {
      throw new ValidationError(
        `Submitted review ${row.id} has no submit time`,
      );
    }
    const reviews = reviewsByProposalId.get(row.assignment.proposalId) ?? [];
    reviews.push({
      phaseId: row.assignment.phaseId,
      answers: rubricReviewDataSchema.parse(row.reviewData).answers,
      reviewerName: redactor.redact(row.assignment.reviewer).name,
      reviewerParticipantNumber: redactor.participantNumberOf(
        row.assignment.reviewer.id,
      ),
      submittedAt: new Date(row.submittedAt).toISOString(),
    });
    reviewsByProposalId.set(row.assignment.proposalId, reviews);
  }

  return {
    phases: rubricPhases,
    includePhasesWithoutReviews,
    reviewsByProposalId,
  };
};
