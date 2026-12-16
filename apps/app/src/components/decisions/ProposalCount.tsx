import { Header3 } from '@op/sense/Header';

import { useTranslations } from '@/lib/i18n';

// "6 of 328 proposals" against the list's total. A filter can reach past the
// phase's pool ("Not advanced" adds what earlier phases left behind), so a
// count above `total` stands alone.
export const ProposalCount = ({
  count,
  total,
}: {
  count: number;
  total?: number;
}) => {
  const t = useTranslations('decisions.proposals');

  if (total == null) {
    return (
      <Header3 aria-live="polite">{t('proposalCount', { count })}</Header3>
    );
  }

  return (
    <span aria-live="polite" className="text-sm text-muted-foreground">
      {count > total ? (
        t('proposalCount', { count })
      ) : (
        <>
          <span className="font-strong text-foreground">{count}</span>{' '}
          {t('ofTotalProposals', { total })}
        </>
      )}
    </span>
  );
};
