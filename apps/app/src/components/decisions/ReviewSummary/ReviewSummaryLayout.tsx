import { refuseDecisionViewer } from '@/utils/refuseDecisionViewer';
import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import { createClient } from '@op/api/serverClient';
import { CommonError } from '@op/common';
import {
  assertInstancePhase,
  getPreviousReviewPhases,
  hasOpenReviews,
  isReviewPhase,
  resolveReviewPhaseId,
  resolveReviewSettings,
} from '@op/common/client';
import { notFound } from 'next/navigation';

import { ReviewSummaryView } from './ReviewSummaryView';

interface ReviewSummaryLayoutProps {
  decisionSlug: string;
  proposalProfileId: string;
}

export async function ReviewSummaryLayout({
  decisionSlug,
  proposalProfileId,
}: ReviewSummaryLayoutProps) {
  const client = await createClient();

  let decisionProfile;
  try {
    decisionProfile = await client.decision.getDecisionBySlug({
      slug: decisionSlug,
    });
  } catch (error) {
    const cause = error instanceof Error ? error.cause : null;
    if (cause instanceof CommonError && cause.statusCode === 403) {
      return refuseDecisionViewer();
    }
    if (cause instanceof CommonError && cause.statusCode === 404) {
      notFound();
    }
    throw error;
  }

  if (!decisionProfile?.processInstance) {
    notFound();
  }

  const isAdmin = Boolean(decisionProfile.processInstance.access?.admin);
  const canReview = Boolean(decisionProfile.processInstance.access?.review);

  if (!isAdmin && !canReview) {
    return refuseDecisionViewer();
  }

  const instanceId = decisionProfile.processInstance.id;

  const { utils, queryClient } = await createServerUtils();

  const [proposal, instance] = await Promise.all([
    (async () => {
      try {
        return await utils.decision.getProposal.fetch({
          profileId: proposalProfileId,
        });
      } catch (error) {
        const cause = error instanceof Error ? error.cause : null;
        // A missing proposal (404) or a malformed proposal id (400) is an
        // unresolvable path → 404; a genuine access denial → 403.
        if (
          cause instanceof CommonError &&
          (cause.statusCode === 404 || cause.statusCode === 400)
        ) {
          notFound();
        }
        if (cause instanceof CommonError && cause.statusCode === 403) {
          return refuseDecisionViewer();
        }
        throw error;
      }
    })(),
    utils.decision.getInstance.fetch({ instanceId }),
  ]);

  if (proposal.processInstanceId !== instanceId) {
    notFound();
  }

  const proposalId = proposal.id;
  // Every read below is phase-scoped; no phase means no review to summarize.
  const phaseId = resolveReviewPhaseId(instance);
  if (!phaseId) {
    notFound();
  }

  // Keyed to the resolved review phase, like the aggregates below.
  const reviewSettings = resolveReviewSettings(
    instance.instanceData ?? {},
    phaseId,
  );

  // Rendered lazily on the client, so nothing to prefetch.
  const previousReviewPhases = getPreviousReviewPhases(
    instance.instanceData ?? {},
    phaseId,
  )
    .filter((phase) => isAdmin || hasOpenReviews(phase))
    .map((phase) => ({ id: phase.phaseId, name: phase.name ?? phase.phaseId }));
  // Mirrors the service's `canReadPhaseReviews`.
  if (!isAdmin && !reviewSettings.openReviews) {
    return refuseDecisionViewer();
  }

  // isReviewPhase guards the resolver's fallback, which returns the current
  // phase when the instance has no review phase at all.
  const isPhaseInProgress =
    phaseId === instance.currentStateId &&
    isReviewPhase(assertInstancePhase({ instance, phaseId }));

  await Promise.all([
    utils.decision.getProposalWithReviewAggregates.prefetch({
      processInstanceId: instanceId,
      proposalId,
      phaseId,
    }),
    // Same key as the query in ReviewSummaryView, `sort` included, or the
    // client refetches on mount.
    utils.decision.listReviewAssignments.prefetch({
      processInstanceId: instanceId,
      proposalProfileId,
      phaseId,
      sort: 'newest',
    }),
    // The left pane's author-notes card reads this unconditionally.
    utils.decision.listProposalRevisionNotes.prefetch({ proposalId }),
  ]);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ReviewSummaryView
        decisionSlug={decisionSlug}
        instanceId={instanceId}
        proposalId={proposalId}
        proposalProfileId={proposalProfileId}
        phaseId={phaseId}
        isPhaseInProgress={isPhaseInProgress}
        reviewSettings={reviewSettings}
        previousReviewPhases={previousReviewPhases}
        isAdmin={isAdmin}
      />
    </HydrationBoundary>
  );
}
