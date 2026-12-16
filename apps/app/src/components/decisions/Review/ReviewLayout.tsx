import { interruptForDecisionError } from '@/utils/interruptForDecisionError';
import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import { createClient } from '@op/api/serverClient';
import {
  getPhaseReviewSettings,
  getPreviousReviewPhases,
  hasOpenReviews,
  type ReviewSettings,
} from '@op/common/client';
import { SplitPane } from '@op/sense/SplitPane';

import { getTranslations } from '@/lib/i18n';

import { ReviewFormProvider } from './ReviewFormContext';
import { ReviewNavbar } from './ReviewNavbar';
import { ReviewProposalPane } from './ReviewProposalPane';
import { ReviewRubricForm } from './ReviewRubricForm';
import type { PreviousReviewPhase } from './ReviewTabs';

interface ReviewLayoutProps {
  decisionSlug: string;
  assignmentId: string;
}

export async function ReviewLayout({
  decisionSlug,
  assignmentId,
}: ReviewLayoutProps) {
  const [t, client, { utils, queryClient }] = await Promise.all([
    getTranslations(),
    createClient(),
    createServerUtils(),
  ]);

  let reviewSettings: ReviewSettings;
  let previousReviewPhases: PreviousReviewPhase[];
  try {
    const [decisionProfile, reviewAssignment] = await Promise.all([
      client.decision.getDecisionBySlug({ slug: decisionSlug }),
      utils.decision.getReviewAssignment.fetch({ assignmentId }),
    ]);

    const instanceData = decisionProfile.processInstance.instanceData;
    const assignmentPhaseId = reviewAssignment.assignment.phaseId;

    // Throws NotFoundError when the assignment's phase is no longer in the
    // instance's phase list (stale assignment) — mapped to notFound() below.
    reviewSettings = getPhaseReviewSettings(instanceData, assignmentPhaseId);

    previousReviewPhases = getPreviousReviewPhases(
      instanceData,
      assignmentPhaseId,
    )
      .filter(hasOpenReviews)
      .map((phase) => ({
        id: phase.phaseId,
        name: phase.name ?? phase.phaseId,
      }));
  } catch (error) {
    await interruptForDecisionError(error);
    throw error;
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ReviewFormProvider
        assignmentId={assignmentId}
        decisionSlug={decisionSlug}
        reviewSettings={reviewSettings}
      >
        <div className="flex h-dvh flex-col overflow-hidden bg-white">
          <ReviewNavbar decisionSlug={decisionSlug} />

          <SplitPane className="mx-auto max-w-6xl" defaultMobileTabId="review">
            <SplitPane.Pane
              id="proposal"
              label={t('decisions.proposals.proposalLabel')}
            >
              <ReviewProposalPane decisionRoot={`/decisions/${decisionSlug}`} />
            </SplitPane.Pane>
            <SplitPane.Pane id="review" label={t('Review')}>
              <ReviewRubricForm previousReviewPhases={previousReviewPhases} />
            </SplitPane.Pane>
          </SplitPane>
        </div>
      </ReviewFormProvider>
    </HydrationBoundary>
  );
}
