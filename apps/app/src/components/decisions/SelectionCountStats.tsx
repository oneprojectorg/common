'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { formatCurrency } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { MoneyAmount } from '@op/common/client';
import { useFormatter } from 'next-intl';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { DecisionStat, DecisionStats } from './DecisionStats';

interface SelectionCountStatsProps {
  processInstanceId: string;
  numSelected: number;
  /** The awards on the current selection; null when the list takes none. */
  allocated: MoneyAmount | null;
  processBudget: number | undefined;
}

/** What the vote count comes to, as the admin's current selection has it. */
export function SelectionCountStats({
  processInstanceId,
  numSelected,
  allocated,
  processBudget,
}: SelectionCountStatsProps) {
  const t = useTranslations('decisions');
  const format = useFormatter();
  const total = allocated
    ? formatCurrency(allocated.amount, undefined, allocated.currency)
    : null;

  return (
    <div aria-live="polite">
      <DecisionStats>
        {/* Turnout is the one figure fetched here; without it the rest stand. */}
        <APIErrorBoundary fallbacks={{ default: () => null }}>
          <Suspense fallback={null}>
            <VotersStat processInstanceId={processInstanceId} />
          </Suspense>
        </APIErrorBoundary>
        <DecisionStat
          value={format.number(numSelected)}
          label={t('proposalsSelectedStat')}
        />
        {allocated && total ? (
          <DecisionStat
            value={
              processBudget === undefined
                ? total
                : t('review.amountOfBudget', {
                    amount: total,
                    budget: formatCurrency(
                      processBudget,
                      undefined,
                      allocated.currency,
                    ),
                  })
            }
            label={t('totalAllocatedStat')}
          />
        ) : null}
      </DecisionStats>
    </div>
  );
}

function VotersStat({ processInstanceId }: { processInstanceId: string }) {
  const t = useTranslations('decisions');
  const format = useFormatter();
  const [progress] = trpc.decision.getVotingProgress.useSuspenseQuery({
    processInstanceId,
  });

  return (
    <DecisionStat
      value={`${format.number(progress.participantsVotedCount)}/${format.number(progress.participantsEligibleCount)}`}
      label={t('participantsVotedStat')}
    />
  );
}
