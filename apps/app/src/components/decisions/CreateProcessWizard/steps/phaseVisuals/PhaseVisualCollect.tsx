import { cn } from '@op/sense/lib/utils';
import { LuClock, LuGlobe } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { CheckMark, Cursor } from './parts';

import styles from './phaseVisuals.module.css';

const COLLECT = {
  question: 1,
  questionTotal: 3,
  daysLeft: 5,
};

export function PhaseVisualCollect() {
  const t = useTranslations('decisions.createWizard.phaseVisuals');

  return (
    <>
      <div className={styles.colCard}>
        <span className={styles.colEyebrow}>
          {t('questionCount', {
            current: COLLECT.question,
            total: COLLECT.questionTotal,
          })}
        </span>
        <span className={cn(styles.serif, styles.colQuestion)}>
          {t('collectQuestion')}
        </span>
        <div className={styles.colInput}>
          <div className={cn(styles.skeleton, styles.colLine1)} />
          <div className={cn(styles.skeleton, styles.colLine2)} />
        </div>
        <div className={styles.colFooter}>
          <span className={cn(styles.pill, styles.colLanguages)}>
            <LuGlobe size={14} />
            {t('collectLanguages')}
          </span>
          <span className={styles.colButton}>
            <span className={styles.colLabel1}>{t('submit')}</span>
            <span className={styles.colLabel2}>
              <CheckMark size={14} />
              {t('submitted')}
            </span>
          </span>
        </div>
      </div>

      <div className={styles.colBadge}>
        <LuClock size={14} />
        {t('closesIn', { count: COLLECT.daysLeft })}
      </div>

      <Cursor className={styles.colCursor} />
    </>
  );
}
