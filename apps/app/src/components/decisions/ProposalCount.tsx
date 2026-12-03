import { Header3 } from '@op/sense/Header';

import { useTranslations } from '@/lib/i18n';

// "328 proposals", or "6 of 328 proposals" once `total` says something was
// filtered out. A filter can reach past the phase's pool ("Not advanced" adds
// what earlier phases left behind), so a count above `total` stands alone.
export const ProposalCount = ({
  count,
  total,
}: {
  count: number;
  total?: number;
}) => {
  const t = useTranslations('decisions.proposals');
  const narrowed = total != null && count < total;

  if (!narrowed) {
    return (
      <Header3 aria-live="polite">
        {t('proposalCount', {
          count,
        })}
      </Header3>
    );
  }

  return (
    <span aria-live="polite" className="flex items-baseline gap-1">
      <Header3>{count}</Header3>
      <span className="text-base text-muted-foreground">
        {t('ofTotalProposals', {
          total,
        })}
      </span>
    </span>
  );
};
