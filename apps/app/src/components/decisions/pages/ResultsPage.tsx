'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { type DecisionAccess, ProposalFilter } from '@op/api/encoders';
import {
  type FormJsonSchema,
  type ResultsDisplay,
  getTemplateBudgetCurrency,
  hasVotingPhase,
} from '@op/common/client';
import { match } from '@op/core';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { LuLeaf } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n/routing';

import {
  ProcessProjectsTabPanel,
  ProcessProjectsTabTrigger,
} from '@/components/projects/ProcessProjects/ProcessProjectsTab';

import { DecisionActionBar } from '../DecisionActionBar';
import { DecisionHero } from '../DecisionHero';
import { DecisionHeroBanner } from '../DecisionHeroBanner';
import {
  DecisionResultsTabPanel,
  DecisionResultsTabs,
} from '../DecisionResultsTabs';
import {
  FinalPhaseSubmissionSuccessDialog,
  QUERY_PARAM as RESULTS_LIVE_QUERY_PARAM,
} from '../FinalPhaseSubmissionSuccessDialog';
import { HowResultsWereCountedButton } from '../HowResultsWereCountedButton';
import { MyBallot, NoVoteFound } from '../MyBallot';
import {
  ProcessSurveyModal,
  hasSurveySkipCookie,
  setSurveySkipCookie,
} from '../ProcessSurveyModal';
import { ProposalListSkeleton } from '../ProposalListSkeleton';
import { ProposalsList } from '../ProposalsList';
import { ResultsList } from '../ResultsList';
import { ResultsStats } from '../ResultsStats';

// Common instance fields used by ResultsPage
interface ResultsPageInstance {
  name: string;
  description: string | null;
  access?: DecisionAccess | null;
  process?: {
    description: string | null;
  } | null;
  instanceData?: {
    // Legacy instances omit `rules` on phases; the ballot tab is gated by
    // `isLegacy` there, so `hasVotingPhase` only reads it on the new schema.
    phases?: readonly {
      phaseId?: string;
      rules?: { voting?: { submit?: boolean } };
    }[];
    overview?: { heroImage?: string } | null;
  } | null;
}

function ResultsPageLegacy({
  instanceId,
  profileSlug,
  display,
}: {
  instanceId: string;
  profileSlug: string;
  display: ResultsDisplay;
}) {
  const [instance] = trpc.decision.getLegacyInstance.useSuspenseQuery({
    instanceId,
  });
  return (
    <ResultsPageContent
      instanceId={instanceId}
      profileSlug={profileSlug}
      display={display}
      instance={instance}
      formSchema={null}
      isLegacy
    />
  );
}

export function ResultsPage({
  instanceId,
  profileSlug,
  decisionSlug,
  display,
  useLegacy = false,
  pinOffset,
}: {
  instanceId: string;
  /** Owner profile slug (e.g. "people-powered") — used for org-specific hero content and legacy URL fallbacks */
  profileSlug: string;
  /** Decision profile slug (e.g. "pp-decides-season-5") — used for building proposal links in the new route structure */
  decisionSlug?: string;
  display: ResultsDisplay;
  /** Use legacy getInstance endpoint (for /profile/[slug]/decisions/[id] route) */
  useLegacy?: boolean;
  /** Sticky filter-bar pin offset, forwarded to ProposalsList. */
  pinOffset?: number;
}) {
  if (useLegacy) {
    return (
      <ResultsPageLegacy
        instanceId={instanceId}
        profileSlug={profileSlug}
        display={display}
      />
    );
  }
  const [instance] = trpc.decision.getInstance.useSuspenseQuery({ instanceId });
  if (!instance.currentStateId) {
    throw new Error('ResultsPage: instance has no currentStateId');
  }
  const [{ formSchema }] =
    trpc.decision.getEffectiveProposalForm.useSuspenseQuery({
      processInstanceId: instanceId,
      phaseId: instance.currentStateId,
    });
  return (
    <ResultsPageContent
      instanceId={instanceId}
      profileSlug={profileSlug}
      decisionSlug={decisionSlug}
      display={display}
      instance={instance}
      formSchema={formSchema?.schema ?? null}
      pinOffset={pinOffset}
    />
  );
}

function ResultsPageContent({
  instanceId,
  profileSlug,
  decisionSlug,
  display,
  instance,
  formSchema,
  isLegacy = false,
  pinOffset,
}: {
  instanceId: string;
  profileSlug: string;
  decisionSlug?: string;
  display: ResultsDisplay;
  instance: ResultsPageInstance;
  formSchema: FormJsonSchema | null;
  isLegacy?: boolean;
  pinOffset?: number;
}) {
  const t = useTranslations('decisions');

  // The "My Ballot" tab only makes sense when a voting phase took place.
  // Legacy instances always had voting, so they keep showing it.
  const showBallotTab =
    isLegacy || hasVotingPhase(instance.instanceData?.phases ?? []);

  // The tab filters on the reader's profile, so it needs one.
  const { user } = useUser();
  const showMyProposalsTab = Boolean(user?.currentProfile?.id);

  // Organization-specific content
  const heroContent = match<{
    title: string;
    description: string;
    about?: string;
  }>(profileSlug, {
    'people-powered': () => ({
      title: t('resultsReadyHeading'),
      description: `Thank you to everyone who participated in ${instance.name}`,
    }),
    cowop: () => ({
      title: t('resultsReadyHeading'),
      description: t('cowopResultsHeader'),
      about: t('cowopResultsAbout'),
    }),
    'one-project': () => ({
      title: t('resultsReadyHeading'),
      description: `Thank you to everyone who participated in ${instance.name}`,
      about: t('horizonResultsAbout'),
    }),
    _: () => ({
      title: t('resultsReadyHeading'),
      description: `Thank you to everyone who participated in ${instance.name}`,
    }),
  });

  const heroImagePath = instance.instanceData?.overview?.heroImage;
  const processCurrency = getTemplateBudgetCurrency(formSchema);
  const hasHeroImage = Boolean(heroImagePath);

  return (
    <>
      <FinalPhaseSubmissionSuccessDialog />
      <ProcessSurveyGate instanceId={instanceId} isLegacy={isLegacy} />
      <DecisionHeroBanner heroImagePath={heroImagePath}>
        <div
          className={cn(
            'mx-auto flex max-w-3xl flex-col justify-center gap-4 px-4 pt-16 pb-8 md:pt-8',
            hasHeroImage && 'text-white',
          )}
        >
          <DecisionHero
            title={heroContent.title}
            description={heroContent.description}
            hasImage={hasHeroImage}
            showTranslateLink={false}
          />

          {/* Optional: the list below reports a failed results query. */}
          <APIErrorBoundary fallbacks={{ default: () => null }}>
            <Suspense fallback={null}>
              <HowResultsWereCountedButton
                instanceId={instanceId}
                className="self-center"
              />
            </Suspense>
          </APIErrorBoundary>

          {['cowop', 'one-project'].includes(profileSlug) ? (
            <DecisionActionBar
              instanceId={instanceId}
              markup={true}
              description={
                heroContent.about ??
                instance.description ??
                instance.process?.description ??
                undefined
              }
            />
          ) : null}
        </div>
      </DecisionHeroBanner>

      <div className="flex w-full justify-center border-t bg-white">
        <div className="flex w-full flex-col gap-8 p-4">
          <Suspense
            fallback={
              <Skeleton className="mx-auto mt-4 h-24 w-full max-w-page" />
            }
          >
            <ResultsStats
              instanceId={instanceId}
              className="mx-auto mt-4 w-full max-w-page"
            />
          </Suspense>
          {/* With no stat cards the tabs come first; the margin makes up the
              3rem the cards would otherwise leave above them. */}
          <DecisionResultsTabs
            className="first:mt-8"
            showBallotTab={showBallotTab}
            showMyProposalsTab={showMyProposalsTab}
            additionalTabs={
              isLegacy ? null : (
                <ProcessProjectsTabTrigger
                  instanceId={instanceId}
                  isAdmin={instance.access?.admin ?? false}
                />
              )
            }
          >
            <DecisionResultsTabPanel value="funded">
              <APIErrorBoundary
                fallbacks={{
                  404: () => (
                    <Empty>
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <LuLeaf className="size-6" />
                        </EmptyMedia>
                        <EmptyTitle>{t('resultsProcessingNotice')}</EmptyTitle>
                        <EmptyDescription>
                          {t('resultsPendingHint')}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ),
                }}
              >
                <Suspense fallback={<ProposalListSkeleton />}>
                  <ResultsList
                    slug={profileSlug}
                    instanceId={instanceId}
                    decisionSlug={decisionSlug}
                    processCurrency={processCurrency}
                    display={display}
                  />
                </Suspense>
              </APIErrorBoundary>
            </DecisionResultsTabPanel>

            <DecisionResultsTabPanel value="all-proposals">
              <Suspense fallback={<ProposalListSkeleton />}>
                <ProposalsList
                  slug={profileSlug}
                  instanceId={instanceId}
                  decisionSlug={decisionSlug}
                  pinnedFilter={ProposalFilter.ALL}
                  phase="results"
                  pinOffset={pinOffset}
                  canExportProcess={instance.access?.admin ?? false}
                />
              </Suspense>
            </DecisionResultsTabPanel>

            {showMyProposalsTab ? (
              <DecisionResultsTabPanel value="my-proposals">
                <Suspense fallback={<ProposalListSkeleton />}>
                  <ProposalsList
                    slug={profileSlug}
                    instanceId={instanceId}
                    decisionSlug={decisionSlug}
                    pinnedFilter={ProposalFilter.MY_PROPOSALS}
                    phase="results"
                    pinOffset={pinOffset}
                  />
                </Suspense>
              </DecisionResultsTabPanel>
            ) : null}

            {showBallotTab ? (
              <DecisionResultsTabPanel value="ballot">
                <APIErrorBoundary
                  fallbacks={{
                    default: () => <NoVoteFound />,
                  }}
                >
                  <Suspense fallback={<ProposalListSkeleton />}>
                    <MyBallot
                      slug={profileSlug}
                      instanceId={instanceId}
                      decisionSlug={decisionSlug}
                    />
                  </Suspense>
                </APIErrorBoundary>
              </DecisionResultsTabPanel>
            ) : null}

            {isLegacy ? null : (
              <ProcessProjectsTabPanel
                instanceId={instanceId}
                processName={instance.name}
                isAdmin={instance.access?.admin ?? false}
              />
            )}
          </DecisionResultsTabs>
        </div>
      </div>
    </>
  );
}

function ProcessSurveyGate({
  instanceId,
  isLegacy,
}: {
  instanceId: string;
  isLegacy?: boolean;
}) {
  const searchParams = useSearchParams();
  // The post-publish success modal owns the screen while `?resultsLive=1` is in
  // the URL. Holding the survey back until that param is stripped prevents the
  // survey's backdrop from intercepting clicks on the success modal.
  const isResultsLiveDialogActive =
    searchParams.get(RESULTS_LIVE_QUERY_PARAM) === '1';
  if (isLegacy || isResultsLiveDialogActive) {
    return null;
  }
  return <ProcessSurveyGateInner instanceId={instanceId} />;
}

function ProcessSurveyGateInner({ instanceId }: { instanceId: string }) {
  const [skipped, setSkipped] = useState(() => hasSurveySkipCookie(instanceId));
  const { data } = trpc.decision.getProcessSurveyResponse.useQuery(
    { processInstanceId: instanceId },
    { retry: false, staleTime: Infinity, enabled: !skipped },
  );

  if (skipped) {
    return null;
  }

  return (
    <ProcessSurveyModal
      instanceId={instanceId}
      isOpen={data?.hasResponded === false}
      onSkip={() => {
        setSurveySkipCookie(instanceId);
        setSkipped(true);
      }}
    />
  );
}
