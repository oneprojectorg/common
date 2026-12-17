import { type SQL, db, eq, exists, inArray, sql } from '@op/db/client';
import {
  type ProposalReviewAssignmentStatus,
  proposalCategories,
  type proposalReviewAssignments,
  proposalReviews,
  proposals,
} from '@op/db/schema';

import {
  type FormSchemaFilterField,
  getFormSchemaFilterFields,
} from '../formSchemaFilter';
import type { FormJsonSchema } from '../types';
import { getPhaseReviewFormSchema } from '../utils/phaseTemplates';
import { reviewerQueuePredicate } from './assignmentEligibility';

/** The review answers, keyed by the review form's property keys. */
export const reviewAnswers = sql`${proposalReviews.reviewData} -> 'answers'`;

/**
 * One reviewer's queue in one phase, narrowed by the queue's own filters. The
 * list, its total and the answer filter counts share it.
 */
export const reviewerQueueScopePredicate = (
  t: typeof proposalReviewAssignments,
  {
    processInstanceId,
    phaseId,
    reviewerProfileId,
    status,
    categoryIds,
    proposalProfileId,
  }: {
    processInstanceId: string;
    phaseId: string;
    reviewerProfileId: string;
    status?: ProposalReviewAssignmentStatus;
    /** Taxonomy term ids: the proposal is in any of the categories. */
    categoryIds?: string[];
    /** Profile id of a single proposal. */
    proposalProfileId?: string;
  },
): SQL => {
  const conditions = [
    reviewerQueuePredicate(t, {
      processInstanceId,
      phaseId,
      reviewerProfileId,
    }),
  ];
  if (status) {
    conditions.push(eq(t.status, status));
  }
  if (categoryIds && categoryIds.length > 0) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(proposalCategories)
          .where(
            sql`${proposalCategories.proposalId} = ${t.proposalId} AND ${inArray(proposalCategories.taxonomyTermId, categoryIds)}`,
          ),
      ),
    );
  }
  if (proposalProfileId) {
    conditions.push(
      exists(
        db
          .select({ id: proposals.id })
          .from(proposals)
          .where(
            sql`${proposals.id} = ${t.proposalId} AND ${eq(proposals.profileId, proposalProfileId)}`,
          ),
      ),
    );
  }
  return sql`(${sql.join(conditions, sql` AND `)})`;
};

/** Assignments whose review (draft or submitted) matches `condition` over `reviewAnswers`. */
export const reviewAnswersPredicate = (
  t: typeof proposalReviewAssignments,
  condition: SQL,
): SQL =>
  exists(
    db
      .select({ one: sql`1` })
      .from(proposalReviews)
      .where(sql`${proposalReviews.assignmentId} = ${t.id} AND ${condition}`),
  );

/** The filter fields of the phase's review form; none when the phase has no review form. */
export const getReviewFormFilterFields = ({
  instance,
  phaseId,
}: {
  instance: {
    phases?: ReadonlyArray<{
      phaseId: string;
      reviewFormSchema?: FormJsonSchema;
    }>;
  };
  phaseId: string;
}): FormSchemaFilterField[] => {
  const reviewFormSchema = getPhaseReviewFormSchema(instance, phaseId);
  return reviewFormSchema ? getFormSchemaFilterFields(reviewFormSchema) : [];
};
