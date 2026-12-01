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

  const hasVotes = stats.membersVoted > 0;
  // No total when the awards are in more than one currency.
  const { totalAllocated } = stats;
  const hasAllocation = totalAllocated !== null && totalAllocated.amount > 0;

  // The list under the tabs already counts the selected proposals, so that
  // figure alone, with no vote and no money beside it, is not worth a row.
  if (!hasVotes && !hasAllocation) {
    return null;
  }

  return (
    <StatCardGroup className={className}>
      {hasVotes && (
        <StatCard label={t('membersVotedStat')}>{stats.membersVoted}</StatCard>
      )}
      <StatCard label={t('proposalsSelectedStat')}>
        {stats.proposalsFunded}
      </StatCard>
      {hasAllocation && (
        <StatCard label={t('totalAllocatedStat')}>
          {formatCurrency(
            totalAllocated.amount,
            undefined,
            totalAllocated.currency,
          )}
        </StatCard>
      )}
    </StatCardGroup>
  );
}
