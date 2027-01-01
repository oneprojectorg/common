import { isolateBidi } from '@/utils/isolateBidi';
import { Header3 } from '@op/sense/Header';

import { useTranslations } from '@/lib/i18n';

// "6 of 328 proposals" against the list's total. A filter can reach past the
// phase's pool ("Not advanced" adds what earlier phases left behind), so a
// count above `total` stands alone.
export const ProposalCount = ({
  count,
  total,
  term,
}: {
  count: number;
  total?: number;
  /** The voter's enrolled term, which names the pool in place of "of N". */
  term?: string;
}) => {
  const t = useTranslations('decisions.proposals');

  // A plain-string message, so the label is isolated with Unicode marks
  // rather than `<bdi>`.
  if (term) {
    return (
      <span aria-live="polite" className="text-sm text-muted-foreground">
        {t('proposalCountInCategory', { count, term: isolateBidi(term) })}
      </span>
    );
  }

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
