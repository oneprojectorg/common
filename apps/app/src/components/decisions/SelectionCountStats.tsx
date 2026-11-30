'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { formatCurrency } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { MoneyAmount } from '@op/common/client';
import { Card, CardContent } from '@op/sense/Card';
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
  const total = allocated
    ? formatCurrency(allocated.amount, undefined, allocated.currency)
    : null;

  return (
    <div
      aria-live="polite"
      className="grid auto-cols-fr gap-6 md:grid-flow-col"
    >
      {/* Turnout is the one figure fetched here; without it the rest stand. */}
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={null}>
          <VotersStat processInstanceId={processInstanceId} />
        </Suspense>
      </APIErrorBoundary>
      <StatCard label={t('proposalsSelectedStat')}>
        <StatValue>{format.number(numSelected)}</StatValue>
      </StatCard>
      {allocated && total ? (
        <StatCard label={t('totalAllocatedStat')}>
          {processBudget === undefined ? (
            <StatValue>{total}</StatValue>
          ) : (
            <ValueOfTotal
              value={total}
              total={formatCurrency(
                processBudget,
                undefined,
                allocated.currency,
              )}
            />
          )}
        </StatCard>
      ) : null}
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
    <StatCard label={t('participantsVotedStat')}>
      <ValueOfTotal
        value={format.number(progress.participantsVotedCount)}
        total={format.number(progress.participantsEligibleCount)}
      />
    </StatCard>
  );
}

const StatCard = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <Card>
    <CardContent className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm text-muted-foreground">{children}</span>
    </CardContent>
  </Card>
);

const StatValue = ({ children }: { children: ReactNode }) => (
  <span className="font-serif text-headline text-foreground tabular-nums">
    {children}
  </span>
);

/** The figure at headline size, and what it is out of beside it in small type. */
function ValueOfTotal({ value, total }: { value: string; total: string }) {
  const t = useTranslations('decisions.review');

  return t.rich('valueOfTotal', {
    value,
    total,
    highlight: (chunks: ReactNode) => <StatValue>{chunks}</StatValue>,
  });
}
