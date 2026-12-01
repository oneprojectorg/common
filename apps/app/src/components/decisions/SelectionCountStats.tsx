'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { formatCurrency } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { MoneyAmount } from '@op/common/client';
import { StatCard, StatCardDetail, StatCardGroup } from '@op/sense/StatCard';
import { useFormatter } from 'next-intl';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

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

  return (
    // Held to the page width while the list under it runs full width. The
    // margins even out the space around it: the list's gap and the toolbar's
    // own padding put 2.75rem below, so the top is made up to the same.
    //
    // Not a live region: the footer announces the selected count, and the
    // total changes with every keystroke in an award field.
    <StatCardGroup className="mx-auto mt-7 mb-2 w-full max-w-page sm:mt-3">
      {/* Turnout is the one figure fetched here; without it the rest stand. */}
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={null}>
          <ParticipantsVotedStat processInstanceId={processInstanceId} />
        </Suspense>
      </APIErrorBoundary>
      <StatCard label={t('proposalsSelectedStat')}>
        {format.number(numSelected)}
      </StatCard>
      {allocated ? (
        <StatCard label={t('totalAllocatedStat')}>
          {processBudget === undefined ? (
            formatCurrency(allocated.amount, undefined, allocated.currency)
          ) : (
            <ValueOfTotal
              value={formatCurrency(
                allocated.amount,
                undefined,
                allocated.currency,
              )}
              total={formatCurrency(
                processBudget,
                undefined,
                allocated.currency,
              )}
            />
          )}
        </StatCard>
      ) : null}
    </StatCardGroup>
  );
}

function ParticipantsVotedStat({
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
    <StatCard label={t('participantsVotedStat')}>
      <ValueOfTotal
        value={format.number(progress.participantsVotedCount)}
        total={format.number(progress.participantsEligibleCount)}
      />
    </StatCard>
  );
}

/** The figure, and what it is out of beside it in small type. */
function ValueOfTotal({ value, total }: { value: string; total: string }) {
  const t = useTranslations('decisions.review');

  return t.rich('valueOfTotal', {
    value,
    total,
    detail: (chunks: ReactNode) => <StatCardDetail>{chunks}</StatCardDetail>,
  });
}
