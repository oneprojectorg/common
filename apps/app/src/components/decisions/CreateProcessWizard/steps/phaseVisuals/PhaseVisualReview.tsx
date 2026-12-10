import { cn } from '@op/sense/lib/utils';

import { useTranslations } from '@/lib/i18n';

import { CheckMark, Cursor } from './parts';

import styles from './phaseVisuals.module.css';

const REVIEW = {
  scale: 5,
  impactScore: 4,
};

export function PhaseVisualReview() {
  const t = useTranslations('decisions.createWizard.phaseVisuals');

  return (
    <>
      <div className={styles.revProposal}>
        <span className={cn(styles.serif, styles.revProposalTitle)}>
          {t('bikeLanes')}
        </span>
        <div className={styles.revImage} />
        <div className={cn(styles.skeleton, styles.revText, styles.w100)} />
        <div className={cn(styles.skeleton, styles.revText, styles.w85)} />
        <div className={cn(styles.skeleton, styles.revText, styles.w55)} />
      </div>

      <div className={styles.revRubric}>
        <div className={styles.revHeader}>
          <span className={styles.revHeaderLabel}>{t('rubric')}</span>
          <span className={cn(styles.pill, styles.revSaved)}>
            <CheckMark size={11} />
            {t('saved')}
          </span>
        </div>

        <div className={styles.revCriterion}>
          {t('impact')}
          <div className={styles.revDots}>
            {Array.from({ length: REVIEW.scale }, (_, index) => (
              <span
                key={index}
                className={cn(
                  styles.revDot,
                  index < REVIEW.impactScore && styles.revDotFilled,
                )}
              />
            ))}
          </div>
        </div>

        <div className={styles.revCriterion}>
          {t('feasibility')}
          <AnimatedDots
            ring={styles.revRingA}
            fills={[styles.revFillA1, styles.revFillA2, styles.revFillA3]}
          />
        </div>

        <div className={styles.revCriterion}>
          {t('cost')}
          <AnimatedDots
            ring={styles.revRingB}
            fills={[styles.revFillB1, styles.revFillB2, styles.revFillB3]}
          />
        </div>
      </div>

      <Cursor className={styles.revCursor} />
    </>
  );
}

function AnimatedDots({
  ring,
  fills,
}: {
  ring?: string;
  fills: Array<string | undefined>;
}) {
  return (
    <div className={styles.revDots}>
      {fills.map((fill, index) => (
        <span
          key={index}
          className={cn(styles.revDot, index === fills.length - 1 && ring)}
        >
          <span className={cn(styles.revFill, fill)} />
        </span>
      ))}
      {Array.from({ length: REVIEW.scale - fills.length }, (_, index) => (
        <span key={`empty-${index}`} className={styles.revDot} />
      ))}
    </div>
  );
}
