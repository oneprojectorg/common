'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { RouterOutput } from '@op/api';
import { type InstancePhaseData } from '@op/api/encoders';
import { getPhaseReviewSettings } from '@op/common/client';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n/routing';

import { DecisionActionBar } from '../DecisionActionBar';
import { DecisionHero } from '../DecisionHero';
import { DecisionHeroBanner } from '../DecisionHeroBanner';
import { useDecisionTranslation } from '../DecisionTranslationContext';
import { ProposalListSkeleton } from '../ProposalListSkeleton';
import { ProposalsList } from '../ProposalsList';
import { ProposalsLoadError } from '../ProposalsLoadError';
import { ReviewProgressStats } from '../Review/ReviewProgressStats';
import { ReviewAllProposalsList } from '../ReviewAllProposalsList';
import { ReviewersTableSection } from '../ReviewAssignments/ReviewersTableSection';
import { ReviewAssignmentsList } from '../ReviewAssignmentsList';
import { DEFAULT_REVIEW_TAB, useReviewTab } from './useReviewTab';

type Instance = RouterOutput['decision']['getInstance'];

export function ReviewPage({
  instance,
  decisionSlug,
  slug,
  pinOffset,
}: {
  instance: Instance;
  decisionSlug: string;
  slug: string;
  /** Sticky filter-bar pin offset, forwarded to ProposalsList. */
  pinOffset?: number;
}) {
  const phases = instance.instanceData?.phases ?? [];
  const currentPhaseId = instance.currentStateId;
  const currentPhase = phases.find(
    (phase): phase is InstancePhaseData => phase.phaseId === currentPhaseId,
  );

  if (!currentPhase) {
    throw new Error(`Phase "${currentPhaseId}" not found in instance phases`);
  }

  const canReview = Boolean(instance.access?.review);
  const isAdmin = Boolean(instance.access?.admin);

  // Client-side mirror of the service's `canReadPhaseReviews` gate.
  const canSeeReviewCounts =
    isAdmin ||
    (canReview &&
      getPhaseReviewSettings({ phases }, currentPhase.phaseId).openReviews);

  const t = useTranslations('decisions');

  const { activeTab, adminActiveTab, handleTabChange } = useReviewTab({
    isAdmin,
    canReview,
  });

  const translation = useDecisionTranslation();
  const phaseAdditionalInfo =
    translation?.additionalInfo ?? currentPhase.additionalInfo;
  const actionBarLabel = phaseAdditionalInfo
    ? t('aboutPhaseHeading')
    : undefined;
  // Only the reviewer-facing phase copy is author-written, so only it
  // goes through translation.
  const heroHeadline = translation?.headline ?? currentPhase.headline;
  const heroDescription =
    translation?.phaseDescription ?? currentPhase.description;
  const heroImagePath = instance.instanceData?.overview?.heroImage;
  const hasHeroImage = Boolean(heroImagePath);

  const assignmentsTabTrigger = (
    <TabsTrigger value="reviewers">{t('reviewersTab')}</TabsTrigger>
  );

  // Same table as /decisions/[slug]/assignments — the tab and the dedicated
  // screen are two entry points onto one surface, and a reviewer row opens
  // the reviewer panel from both.
  const assignmentsTabContent = (
    <TabsContent value="reviewers" className="grow sm:p-0">
      <ReviewersTableSection
        decisionSlug={decisionSlug}
        ownerSlug={slug}
        processInstanceId={instance.id}
        phaseId={currentPhase.phaseId}
      />
    </TabsContent>
  );

  const allProposalsList = (
    <ReviewAllProposalsList
      processInstanceId={instance.id}
      slug={slug}
      decisionSlug={decisionSlug}
      access={instance.access}
      currentPhase={currentPhase}
      canSeeReviewProgress={canSeeReviewCounts}
      pinOffset={pinOffset}
      proposalTemplate={instance.instanceData?.proposalTemplate}
    />
  );

  const proposalsLoadErrorFallback = {
    default: () => <ProposalsLoadError />,
  };

  return (
    <div className="min-h-full">
      <DecisionHeroBanner heroImagePath={heroImagePath}>
        <div className="mx-auto flex max-w-3xl flex-col items-center justify-center gap-4 px-4 pt-16 pb-8 md:pb-16">
          <DecisionHero
            title={
              isAdmin
                ? t('review.reviewProgressHeading')
                : (heroHeadline ?? t('reviewProposalsHeading'))
            }
            description={
              !isAdmin && heroDescription ? <p>{heroDescription}</p> : undefined
            }
            hasImage={hasHeroImage}
          >
            {isAdmin ? null : (
              <DecisionActionBar
                instanceId={instance.id}
                description={phaseAdditionalInfo}
                label={actionBarLabel}
                markup={!!translation?.additionalInfo}
                showSubmitButton={false}
              />
            )}
          </DecisionHero>
        </div>
      </DecisionHeroBanner>

      <div className="flex w-full justify-center bg-white">
        <div className="w-full p-4 sm:p-8">
          <div className="mx-auto flex w-full max-w-page flex-col gap-8">
            {isAdmin ? (
              <div className="mt-4 sm:mt-0">
                <ReviewProgressStats
                  processInstanceId={instance.id}
                  phaseId={currentPhase.phaseId}
                />
              </div>
            ) : null}
            {canReview ? (
              <Tabs
                className="gap-6"
                value={activeTab}
                onValueChange={handleTabChange}
              >
                <div className="w-full border-b">
                  <TabsList variant="line" className="-ms-3">
                    <TabsTrigger value="to-review">
                      {t('proposalsToReviewTab')}
                    </TabsTrigger>
                    <TabsTrigger value="all-proposals">
                      {t('allProposalsTab')}
                    </TabsTrigger>
                    {isAdmin ? assignmentsTabTrigger : null}
                  </TabsList>
                </div>

                <TabsContent value="to-review" className="grow sm:p-0">
                  <APIErrorBoundary fallbacks={proposalsLoadErrorFallback}>
                    <Suspense fallback={<ProposalListSkeleton />}>
                      <ReviewAssignmentsList
                        processInstanceId={instance.id}
                        decisionSlug={decisionSlug}
                        access={instance.access}
                        pinOffset={pinOffset}
                      />
                    </Suspense>
                  </APIErrorBoundary>
                </TabsContent>

                <TabsContent value="all-proposals" className="grow sm:p-0">
                  {allProposalsList}
                </TabsContent>

                {isAdmin ? assignmentsTabContent : null}
              </Tabs>
            ) : isAdmin ? (
              <Tabs
                className="gap-6"
                value={adminActiveTab}
                onValueChange={handleTabChange}
              >
                <div className="w-full border-b">
                  <TabsList variant="line" className="-ms-3">
                    <TabsTrigger value={DEFAULT_REVIEW_TAB}>
                      {t('allProposalsTab')}
                    </TabsTrigger>
                    {assignmentsTabTrigger}
                  </TabsList>
                </div>

                <TabsContent value={DEFAULT_REVIEW_TAB} className="grow sm:p-0">
                  {allProposalsList}
                </TabsContent>

                {assignmentsTabContent}
              </Tabs>
            ) : (
              <APIErrorBoundary fallbacks={proposalsLoadErrorFallback}>
                <Suspense fallback={<ProposalListSkeleton />}>
                  <ProposalsList
                    slug={slug}
                    instanceId={instance.id}
                    decisionSlug={decisionSlug}
                    permissions={instance.access}
                    currentPhase={currentPhase}
                    pinOffset={pinOffset}
                  />
                </Suspense>
              </APIErrorBoundary>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
