'use client';

import { useDisplayTimeZone } from '@/hooks/useDisplayTimeZone';
import { formatDeadline } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import { type InstancePhaseData } from '@op/api/encoders';
import { useLocale } from 'next-intl';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n/routing';

import { DecisionActionBar } from '../DecisionActionBar';
import { DecisionHero } from '../DecisionHero';
import { DecisionHeroBanner } from '../DecisionHeroBanner';
import { useDecisionTranslation } from '../DecisionTranslationContext';
import { MemberParticipationFacePile } from '../MemberParticipationFacePile';
import { AddPaperBallotsAction } from '../PaperBallot/AddPaperBallotsAction';
import { PrintBallotsAction } from '../PaperBallot/PrintBallotsAction';
import { usePaperBallotsTab } from '../PaperBallot/usePaperBallotsTab';
import { ProposalListSkeleton } from '../ProposalListSkeleton';
import { ProposalsList } from '../ProposalsList';
import { VotingProgressStats } from '../VotingProgressStats';

export function VotingPage({
  instanceId,
  slug,
  decisionSlug,
  pinOffset,
}: {
  instanceId: string;
  slug: string;
  /** Decision profile slug for building proposal links */
  decisionSlug?: string;
  /** Sticky filter-bar pin offset, forwarded to ProposalsList. */
  pinOffset?: number;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const timeZone = useDisplayTimeZone();
  const translation = useDecisionTranslation();
  const paperBallotsTab = usePaperBallotsTab();

  const [[instance, voteStatus, { items: submitters, total }]] =
    trpc.useSuspenseQueries((t) => [
      t.decision.getInstance({ instanceId }),
      t.decision.getVotingStatus({ processInstanceId: instanceId }),
      t.decision.listProposalSubmitters({ processInstanceId: instanceId }),
    ]);

  const phases = instance.instanceData?.phases ?? [];
  const currentPhaseId = instance.currentStateId;
  const currentPhaseIndex = phases.findIndex(
    (p) => p.phaseId === currentPhaseId,
  );
  const currentPhase =
    currentPhaseIndex >= 0
      ? (phases[currentPhaseIndex] as InstancePhaseData)
      : undefined;
  const nextPhase =
    currentPhaseIndex >= 0
      ? (phases[currentPhaseIndex + 1] as InstancePhaseData | undefined)
      : undefined;

  const hasVoted = voteStatus.hasVoted;

  const heroTitle = hasVoted
    ? t('decisions.ballotSubmittedNotice')
    : (translation?.headline ??
      currentPhase?.headline ??
      t('decisions.votingOpenHeading'));

  const resultsDate = nextPhase?.startDate
    ? formatDeadline(nextPhase.startDate, locale, timeZone)
    : undefined;

  const heroDescription = hasVoted
    ? resultsDate
      ? t('decisions.resultsShareDate', { date: resultsDate })
      : undefined
    : (translation?.phaseDescription ?? currentPhase?.description);

  const actionBarDescription =
    translation?.additionalInfo ?? currentPhase?.additionalInfo;
  const heroImagePath = instance.instanceData?.overview?.heroImage;
  const hasHeroImage = Boolean(heroImagePath);

  return (
    <div className="min-h-full">
      <DecisionHeroBanner heroImagePath={heroImagePath}>
        <div className="mx-auto flex max-w-3xl flex-col justify-center gap-4 px-4 pt-16 pb-8 md:pb-16">
          <DecisionHero
            title={heroTitle}
            description={heroDescription ? <p>{heroDescription}</p> : undefined}
            hasImage={hasHeroImage}
          />

          <MemberParticipationFacePile
            submitters={submitters}
            total={total}
            hasImage={hasHeroImage}
          />

          <DecisionActionBar
            instanceId={instanceId}
            markup={!!translation?.additionalInfo}
            description={actionBarDescription}
            showSubmitButton={false}
          >
            <PrintBallotsAction />
            <AddPaperBallotsAction />
          </DecisionActionBar>
        </div>
      </DecisionHeroBanner>

      <div className="flex w-full justify-center bg-white">
        <div className="flex w-full flex-col gap-8 p-4 sm:p-8">
          {instance.access?.admin ? (
            <div className="mx-auto mt-4 w-full max-w-page sm:mt-0">
              <VotingProgressStats processInstanceId={instanceId} />
            </div>
          ) : null}
          <Suspense fallback={<ProposalListSkeleton />}>
            <ProposalsList
              slug={slug}
              instanceId={instanceId}
              decisionSlug={decisionSlug}
              permissions={instance.access}
              currentPhase={currentPhase}
              pinOffset={pinOffset}
              showFilterTabs
              extraTab={paperBallotsTab}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
