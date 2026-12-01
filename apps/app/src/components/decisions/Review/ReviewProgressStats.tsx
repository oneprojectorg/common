'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Skeleton } from '@op/sense/Skeleton';
import { StatCard, StatCardGroup } from '@op/sense/StatCard';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

export function ReviewProgressStats({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}) {
  return (
    <APIErrorBoundary fallbacks={{ default: () => null }}>
      <Suspense fallback={<ReviewProgressStatsSkeleton />}>
        <ReviewProgressStatsContent
          processInstanceId={processInstanceId}
          phaseId={phaseId}
        />
      </Suspense>
    </APIErrorBoundary>
  );
}

function ReviewProgressStatsContent({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}) {
  const t = useTranslations('decisions.review');

  const [progress] = trpc.decision.getPhaseReviewProgress.useSuspenseQuery({
    processInstanceId,
    phaseId,
  });

  return (
    <StatCardGroup>
      <StatCard label={t('proposalsReviewedStat')}>
        {`${progress.proposalsReviewedCount}/${progress.proposalsTotalCount}`}
      </StatCard>
      <StatCard label={t('activeReviewersHeading')}>
        {`${progress.activeReviewersCount}/${progress.reviewersTotalCount}`}
      </StatCard>
      {progress.daysLeft !== null ? (
        <StatCard label={t('daysLeftLabel')}>{progress.daysLeft}</StatCard>
      ) : null}
    </StatCardGroup>
  );
}

function ReviewProgressStatsSkeleton() {
  return (
    <StatCardGroup>
      {Array.from({ length: 3 }, (_, i) => (
        <StatCard key={i} label={<Skeleton className="h-4 w-24" />}>
          <Skeleton className="h-8 w-16" />
        </StatCard>
      ))}
    </StatCardGroup>
  );
}
