import { count, db, eq, sql } from '@op/db/client';
import {
  ProposalReviewState,
  proposalReviewAssignments,
  proposalReviews,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { UnauthorizedError } from '../../../utils';
import { assertProfileAccess } from '../../assert';
import { toAccountContact } from '../../profile/schemas/accountContact';
import { withAccountContact } from '../../profile/withAccountContact';
import { getEligibleReviewerProfileIds } from '../getEligibleReviewerProfileIds';
import { getInstance } from '../getInstance';
import { listAssignmentsForReviewer } from '../listReviewAssignments';
import {
  getReviewerRedactor,
  resolveShownProfileId,
} from '../reviewerPseudonyms';
import type { InstancePhaseRef } from '../schemas/instance';
import {
  type ReviewerAssignments,
  reviewerAssignmentsSchema,
} from '../schemas/reviewAssignments';
import { assertInstancePhase } from '../utils/instance';
import { reviewerQueuePredicate } from './assignmentEligibility';
import { openAssignmentFilter } from './phaseReviewerRollup';

interface ReviewerQueueTotals {
  assignedCount: number;
  submittedCount: number;
  draftCount: number;
  remainingCount: number;
  lastSubmittedAt: string | null;
  startedAt: string | null;
}

/** One page of a reviewer's queue for the admin screen, with whole-queue totals. */
export async function listReviewerAssignments({
  user,
  processInstanceId,
  phaseId,
  reviewerProfileId: shownReviewerProfileId,
  cursor,
  limit,
}: InstancePhaseRef & {
  user: User;
  reviewerProfileId: string;
  /** Opaque position from the previous page's `next`. */
  cursor?: string | null;
  limit: number;
}): Promise<ReviewerAssignments> {
  const instance = await getInstance({ instanceId: processInstanceId, user });

  // No org fallback: legacy instances without their own profile fail closed.
  if (!instance.profileId) {
    throw new UnauthorizedError("You don't have access to do this");
  }
  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: { decisions: permission.ADMIN },
  });

  assertInstancePhase({ instance, phaseId });

  const reviewerProfileId = await resolveShownProfileId(
    instance.profileId,
    shownReviewerProfileId,
    { viewerAuthUserId: user.id },
  );
  if (!reviewerProfileId) {
    return reviewerAssignmentsSchema.parse({
      reviewer: null,
      isEligible: false,
      ...EMPTY_QUEUE_TOTALS,
      items: [],
      next: null,
      total: 0,
    });
  }

  const [reviewer, queue, totals, eligibleProfileIds, redactor] =
    await Promise.all([
      db.query.profiles.findFirst({
        where: { id: reviewerProfileId },
        columns: {
          id: true,
          name: true,
          slug: true,
          avatarImageId: true,
        },
        with: withAccountContact,
      }),
      listAssignmentsForReviewer({
        instance,
        reviewerProfileId,
        phaseId,
        // A worklist, not the reviewer's own coverage-spreading order.
        sort: 'oldest',
        cursor,
        limit,
      }),
      getReviewerQueueTotals({ processInstanceId, phaseId, reviewerProfileId }),
      getEligibleReviewerProfileIds({ decisionProfileId: instance.profileId }),
      getReviewerRedactor(instance.profileId, [reviewerProfileId]),
    ]);

  // Any id can be put in the URL; withhold identity unless tied to this process.
  const isEligible = eligibleProfileIds.includes(reviewerProfileId);
  const isAssociated = isEligible || totals.assignedCount > 0;

  return reviewerAssignmentsSchema.parse({
    reviewer:
      isAssociated && reviewer
        ? {
            ...redactor.redact({
              id: reviewer.id,
              name: reviewer.name,
              slug: reviewer.slug,
              avatarImageId: reviewer.avatarImageId,
            }),
            contact: redactor.isAnonymous(reviewer.id)
              ? null
              : toAccountContact(reviewer.account?.authUser),
          }
        : null,
    isEligible,
    ...totals,
    items: queue.items,
    next: queue.next,
    total: queue.total,
  });
}

const EMPTY_QUEUE_TOTALS: ReviewerQueueTotals = {
  assignedCount: 0,
  submittedCount: 0,
  draftCount: 0,
  remainingCount: 0,
  lastSubmittedAt: null,
  startedAt: null,
};

/** Whole-queue counts over the same set the paged list shows. */
async function getReviewerQueueTotals({
  processInstanceId,
  phaseId,
  reviewerProfileId,
}: {
  processInstanceId: string;
  phaseId: string;
  reviewerProfileId: string;
}): Promise<ReviewerQueueTotals> {
  const reviewOfAssignment = eq(
    proposalReviews.assignmentId,
    proposalReviewAssignments.id,
  );
  const reviewerQueue = reviewerQueuePredicate(proposalReviewAssignments, {
    processInstanceId,
    phaseId,
    reviewerProfileId,
  });

  const [row] = await db
    .select({
      assignedCount: count(proposalReviewAssignments.id),
      submittedCount:
        sql<number>`(count(*) filter (where ${proposalReviews.state} = ${ProposalReviewState.SUBMITTED}))::int`.mapWith(
          Number,
        ),
      draftCount:
        sql<number>`(count(*) filter (where ${proposalReviews.state} = ${ProposalReviewState.DRAFT}))::int`.mapWith(
          Number,
        ),
      remainingCount:
        sql<number>`(count(*) filter (where ${openAssignmentFilter()}))::int`.mapWith(
          Number,
        ),
      lastSubmittedAt: sql<
        string | null
      >`max(${proposalReviews.submittedAt}) filter (where ${proposalReviews.state} = ${ProposalReviewState.SUBMITTED})`,
      startedAt: sql<string | null>`min(${proposalReviews.createdAt})`,
    })
    .from(proposalReviewAssignments)
    .leftJoin(proposalReviews, reviewOfAssignment)
    .where(reviewerQueue);

  return {
    assignedCount: row?.assignedCount ?? 0,
    submittedCount: row?.submittedCount ?? 0,
    draftCount: row?.draftCount ?? 0,
    remainingCount: row?.remainingCount ?? 0,
    lastSubmittedAt: row?.lastSubmittedAt ?? null,
    startedAt: row?.startedAt ?? null,
  };
}
