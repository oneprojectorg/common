import { eq, sql } from '@op/db/client';
import {
  type ProposalReviewAssignmentStatus,
  proposalReviewAssignments,
  proposalReviews,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  type FormSchemaFilter,
  type FormSchemaFilterFields,
  formSchemaFilterFieldsSchema,
  getFormSchemaFilterCounts,
} from './formSchemaFilter';
import { assertReviewerQueueAccess } from './reviews/reviewerQueueAuth';
import {
  getReviewFormFilterFields,
  reviewAnswers,
  reviewerQueueScopePredicate,
} from './reviews/reviewerQueueScope';

/**
 * The filter fields of the phase's review form, with the count of the
 * reviewer's assignments for each option. The scope is the one
 * `listReviewAssignments` uses for the same inputs.
 */
export async function getReviewAssignmentFilterFields({
  processInstanceId,
  phaseId,
  status,
  categoryIds,
  proposalProfileId,
  answerFilter,
  user,
}: {
  processInstanceId: string;
  phaseId: string;
  status?: ProposalReviewAssignmentStatus;
  categoryIds?: string[];
  proposalProfileId?: string;
  /** The applied answer filter; each field's counts leave out its own selection. */
  answerFilter?: FormSchemaFilter;
  user: User;
}): Promise<FormSchemaFilterFields> {
  const { instance, reviewerProfileId } = await assertReviewerQueueAccess({
    processInstanceId,
    phaseId,
    user,
  });

  const fields = await getFormSchemaFilterCounts({
    fields: getReviewFormFilterFields({ instance, phaseId }),
    filter: answerFilter ?? {},
    values: reviewAnswers,
    scope: sql`${proposalReviewAssignments}
      INNER JOIN ${proposalReviews}
        ON ${eq(proposalReviews.assignmentId, proposalReviewAssignments.id)}
      WHERE ${reviewerQueueScopePredicate(proposalReviewAssignments, {
        processInstanceId,
        phaseId,
        reviewerProfileId,
        status,
        categoryIds,
        proposalProfileId,
      })}`,
  });

  return formSchemaFilterFieldsSchema.parse({ fields });
}
