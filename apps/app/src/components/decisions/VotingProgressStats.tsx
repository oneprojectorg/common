'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Skeleton } from '@op/sense/Skeleton';
import { StatCard, StatCardGroup } from '@op/sense/StatCard';
import { useFormatter } from 'next-intl';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';

export function VotingProgressStats({
  processInstanceId,
}: {
  processInstanceId: string;
}) {
  return (
    <div aria-live="polite">
      <APIErrorBoundary fallbacks={{ default: () => <ErrorMessage /> }}>
        <Suspense fallback={<VotingProgressStatsSkeleton />}>
          <VotingProgressStatsSuspense processInstanceId={processInstanceId} />
        </Suspense>
      </APIErrorBoundary>
    </div>
  );
}

function VotingProgressStatsSuspense({
  processInstanceId,
}: {
  processInstanceId: string;
}) {
  const t = useTranslations('decisions');
  const format = useFormatter();

  const [progress] = trpc.decision.getVotingProgress.useSuspenseQuery({
    processInstanceId,
  });

  return (
    <DecisionStats>
      <ParticipantsVotedStat progress={progress} />
      <DecisionStat
        value={format.number(progress.turnoutPercentage / 100, {
          style: 'percent',
        })}
        label={t('turnoutStat')}
      />
      {progress.daysLeft !== null ? (
        <StatCard label={t('daysLeftStat')}>
          {format.number(progress.daysLeft)}
        </StatCard>
      ) : null}
    </StatCardGroup>
  );
}

function VotingProgressStatsSkeleton() {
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

/** Voters out of those eligible, as "12/40". */
export function ParticipantsVotedStat({
  progress,
}: {
  progress: {
    participantsVotedCount: number;
    participantsEligibleCount: number;
  };
}) {
  const t = useTranslations('decisions');
  const format = useFormatter();

  return (
    <DecisionStat
      value={`${format.number(progress.participantsVotedCount)}/${format.number(progress.participantsEligibleCount)}`}
      label={t('participantsVotedStat')}
    />
  );
}
