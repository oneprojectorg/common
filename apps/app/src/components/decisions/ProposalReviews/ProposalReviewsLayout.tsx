import { refuseDecisionViewer } from '@/utils/refuseDecisionViewer';
import { createClient } from '@op/api/serverClient';
import { CommonError } from '@op/common';
import { resolveReviewPhaseId, resolveReviewSettings } from '@op/common/client';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { ReviewLayout } from '@/components/decisions/Review/ReviewLayout';
import { ReviewSkeleton } from '@/components/decisions/Review/ReviewSkeleton';
import { ReviewSummaryLayout } from '@/components/decisions/ReviewSummary/ReviewSummaryLayout';
import { ReviewSummarySkeleton } from '@/components/decisions/ReviewSummary/ReviewSummarySkeleton';

interface ProposalReviewsLayoutProps {
  decisionSlug: string;
  proposalProfileId: string;
}

interface ReviewerReviewProps {
  decisionSlug: string;
  processInstanceId: string;
  proposalProfileId: string;
  phaseId: string;
  canReadOpenReviews: boolean;
}

/**
 * Resolves the proposal-keyed reviews URL per viewer:
 *   1. instance admin        → the "Review Progress" summary screen
 *   2. reviewer assigned in the current phase → their own review screen
 *   3. unassigned reviewer, the most recent review phase has open reviews →
 *      the summary screen, read-only
 *   4. anyone else           → refuseDecisionViewer()
 *
 * Once the instance advances past the review phase, a reviewer's own review is
 * reachable through its `/reviews/[assignmentId]` link, and this URL belongs to
 * the summary (which walks back to the last review phase).
 *
 * Only the slug fetch that picks the branch is awaited here — the route's
 * neutral `loading.tsx` shell covers it. Each branch then streams behind the
 * skeleton of the screen it resolves to, so a viewer sees one skeleton shape,
 * not a route-shaped one replaced by a role-shaped one.
 */
export async function ProposalReviewsLayout({
  decisionSlug,
  proposalProfileId,
}: ProposalReviewsLayoutProps) {
  const client = await createClient();

  let decisionProfile;
  try {
    decisionProfile = await client.decision.getDecisionBySlug({
      slug: decisionSlug,
    });
  } catch (error) {
    await interruptForCommonError(error);
    throw error;
  }

  if (!decisionProfile?.processInstance) {
    notFound();
  }

  if (decisionProfile.processInstance.access?.admin) {
    return (
      <Suspense fallback={<ReviewSummarySkeleton />}>
        <ReviewSummaryLayout
          decisionSlug={decisionSlug}
          proposalProfileId={proposalProfileId}
        />
      </Suspense>
    );
  }

  // The reviewer branch means "review now", so it is scoped to the current
  // phase — a stateless instance has no phase to review in.
  const phaseId = decisionProfile.processInstance.currentStateId;
  if (!phaseId) {
    return refuseDecisionViewer();
  }

  const canReadOpenReviews =
    Boolean(decisionProfile.processInstance.access?.review) &&
    resolveReviewSettings(
      decisionProfile.processInstance.instanceData ?? {},
      resolveReviewPhaseId(decisionProfile.processInstance),
    ).openReviews;

  return (
    <Suspense fallback={<ReviewSkeleton />}>
      <ReviewerReview
        decisionSlug={decisionSlug}
        processInstanceId={decisionProfile.processInstance.id}
        proposalProfileId={proposalProfileId}
        phaseId={phaseId}
        canReadOpenReviews={canReadOpenReviews}
      />
    </Suspense>
  );
}

/**
 * Resolves the viewer's assignment for this proposal in `phaseId` and hands it
 * to the review screen. Suspended by the caller so the wait runs behind the
 * review screen's own skeleton.
 */
async function ReviewerReview({
  decisionSlug,
  processInstanceId,
  proposalProfileId,
  phaseId,
  canReadOpenReviews,
}: ReviewerReviewProps) {
  const client = await createClient();

  let assignmentId: string | undefined;
  try {
    // 'newest' orders by assignedAt (id tie-break) in SQL, so the first row is
    // the latest of this phase's assignments.
    const { items: assignments } = await client.decision.listReviewAssignments({
      processInstanceId,
      proposalProfileId,
      phaseId,
      sort: 'newest',
    });

    assignmentId = assignments[0]?.assignment.id;
  } catch (error) {
    await interruptForCommonError(error);
    throw error;
  }

  if (!assignmentId) {
    if (canReadOpenReviews) {
      return (
        <Suspense fallback={<ReviewSummarySkeleton />}>
          <ReviewSummaryLayout
            decisionSlug={decisionSlug}
            proposalProfileId={proposalProfileId}
          />
        </Suspense>
      );
    }

    // Neither admin nor a reviewer of this proposal.
    return refuseDecisionViewer();
  }

  return (
    <ReviewLayout decisionSlug={decisionSlug} assignmentId={assignmentId} />
  );
}

/**
 * Maps a tRPC failure to the interrupt both review layouts use. 401 joins 403 so
 * an anonymous SSR pass is refused instead of a 500.
 */
async function interruptForCommonError(error: unknown): Promise<void> {
  const cause = error instanceof Error ? error.cause : null;
  if (!(cause instanceof CommonError)) {
    return;
  }
  if (cause.statusCode === 401 || cause.statusCode === 403) {
    return refuseDecisionViewer();
  }
  if (cause.statusCode === 404 || cause.statusCode === 400) {
    notFound();
  }
}
