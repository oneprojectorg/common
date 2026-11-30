'use client';

import { formatCurrency } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import { StatCard, StatCardGroup } from '@op/sense/StatCard';

import { useTranslations } from '@/lib/i18n';

interface ResultsStatsProps {
  instanceId: string;
  className?: string;
}

export function ResultsStats({ instanceId, className }: ResultsStatsProps) {
  const t = useTranslations('decisions');

  const [stats] = trpc.decision.getResultsStats.useSuspenseQuery({
    instanceId,
  });

  if (!stats) {
    return null;
  }

  return (
    <StatCardGroup className={className}>
      {stats.membersVoted > 0 && (
        <StatCard label={t('membersVotedStat')}>{stats.membersVoted}</StatCard>
      )}
      <StatCard label={t('proposalsSelectedStat')}>
        {stats.proposalsFunded}
      </StatCard>
      {stats.totalAllocated > 0 && (
        <StatCard label={t('totalAllocatedStat')}>
          {formatCurrency(stats.totalAllocated)}
        </StatCard>
      )}
    </StatCardGroup>
  );
}
