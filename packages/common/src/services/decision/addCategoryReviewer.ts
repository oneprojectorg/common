import { db } from '@op/db/client';
import { type CategoryReviewer, categoryReviewers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { NotFoundError, ValidationError } from '../../utils';
import { assertCategoryReviewerAdmin } from './categoryReviewerHelpers';
import { getEligibleReviewerProfileIds } from './getEligibleReviewerProfileIds';
import { reconcileReviewAssignments } from './reconcileReviewAssignments';
import { resolveShownProfileId } from './reviewerPseudonyms';

/**
 * Adds a reviewer to a category's scope (admin-gated), idempotent via ON
 * CONFLICT. Only a current eligible reviewer can be added; a scope row can
 * still dangle later, when the reviewer loses eligibility.
 */
export async function addCategoryReviewer({
  processInstanceId,
  taxonomyTermId,
  reviewerProfileId: shownReviewerProfileId,
  phaseId,
  user,
}: {
  processInstanceId: string;
  taxonomyTermId: string;
  reviewerProfileId: string;
  phaseId?: string;
  user: User;
}): Promise<CategoryReviewer> {
  const instance = await assertCategoryReviewerAdmin({
    processInstanceId,
    user,
  });
  const [resolvedReviewerProfileId, eligibleReviewerProfileIds] =
    await Promise.all([
      resolveShownProfileId(instance.profileId, shownReviewerProfileId, {
        viewerAuthUserId: user.id,
      }),
      instance.profileId
        ? getEligibleReviewerProfileIds({
            decisionProfileId: instance.profileId,
          })
        : Promise.resolve<string[]>([]),
    ]);
  const reviewerProfileId =
    resolvedReviewerProfileId &&
    eligibleReviewerProfileIds.includes(resolvedReviewerProfileId)
      ? resolvedReviewerProfileId
      : null;
  if (!reviewerProfileId) {
    throw new ValidationError('Unknown reviewer');
  }

  const [inserted] = await db
    .insert(categoryReviewers)
    .values({
      processInstanceId,
      taxonomyTermId,
      reviewerProfileId,
      phaseId: phaseId ?? null,
    })
    .onConflictDoNothing()
    .returning();

  // On conflict RETURNING is empty (DO NOTHING), so re-select the pre-existing
  // row to stay idempotent.
  const row =
    inserted ??
    (await db.query.categoryReviewers.findFirst({
      where: {
        processInstanceId,
        taxonomyTermId,
        reviewerProfileId,
        phaseId: phaseId ?? { isNull: true },
      },
    }));

  if (!row) {
    // Only reachable if the row was removed concurrently between the two statements.
    throw new NotFoundError('Category reviewer could not be resolved');
  }

  // Mid-phase add: immediately create the newly-justified assignments for this
  // category's in-phase proposals (add-only — the reconcile prunes nothing on
  // an add). Runs on both the fresh-insert and already-present paths so a
  // first-time scope add backfills. A no-op unless the instance is in a live
  // by_category review phase.
  await reconcileReviewAssignments({
    instanceId: processInstanceId,
    affected: { taxonomyTermId },
  });

  return { ...row, reviewerProfileId: shownReviewerProfileId };
}
