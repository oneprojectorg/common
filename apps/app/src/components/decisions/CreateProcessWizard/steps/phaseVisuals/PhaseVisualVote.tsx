import { cn } from '@op/sense/lib/utils';
import { useFormatter } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

import { CheckMark, Cursor } from './parts';

import styles from './phaseVisuals.module.css';

const VOTE = {
  budget: 50_000,
  picks: [
    {
      key: 'communityGarden',
      amount: 15_000,
      row: styles.voteRow1,
      check: styles.voteCheck1,
    },
    {
      key: 'bikeLanes',
      amount: 25_000,
      row: styles.voteRow2,
      check: styles.voteCheck2,
    },
  ],
  skipped: { key: 'libraryHours', amount: 20_000 },
} satisfies {
  budget: number;
  picks: Array<{
    key: 'communityGarden' | 'bikeLanes';
    amount: number;
    row?: string;
    check?: string;
  }>;
  skipped: { key: 'libraryHours'; amount: number };
};

export function PhaseVisualVote() {
  const t = useTranslations('decisions.createWizard.phaseVisuals');
  const format = useFormatter();
  const money = (value: number) =>
    format.number(value, {
      style: 'currency',
      currency: 'USD',
      notation: 'compact',
    });

  const spentSteps = VOTE.picks.reduce(
    (steps, pick) => [...steps, (steps.at(-1) ?? 0) + pick.amount],
    [0],
  );
  const spentClasses = [
    styles.voteSpent0,
    styles.voteSpent1,
    styles.voteSpent2,
  ];

  return (
    <>
      <div className={styles.voteCard}>
        <div className={styles.voteHeader}>
          <span className={cn(styles.serif, styles.voteTitle)}>
            {t('yourBudget')}
          </span>
          <span className={styles.voteTotal}>
            {t.rich('budgetSpent', {
              total: money(VOTE.budget),
              spent: () => (
                <span className={styles.voteSpent}>
                  {spentSteps.map((value, index) => (
                    <span key={value} className={spentClasses[index]}>
                      {money(value)}
                    </span>
                  ))}
                </span>
              ),
            })}
          </span>
        </div>

        <div className={styles.voteTrack}>
          <div className={styles.voteBar} />
        </div>

        {VOTE.picks.map((pick) => (
          <div key={pick.key} className={cn(styles.voteRow, pick.row)}>
            <span className={styles.voteRowName}>
              <CheckMark
                size={16}
                className={cn(styles.voteCheck, pick.check)}
              />
              {t(pick.key)}
            </span>
            <span className={styles.voteRowAmount}>{money(pick.amount)}</span>
          </div>
        ))}

        <div className={cn(styles.voteRow, styles.voteRowSkipped)}>
          <span className={styles.voteRowSkippedName}>
            {t(VOTE.skipped.key)}
          </span>
          <span className={styles.voteRowSkippedAmount}>
            {money(VOTE.skipped.amount)}
          </span>
        </div>
      </div>

      <Cursor className={styles.voteCursor} />
    </>
  );
}
