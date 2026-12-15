import { cn } from '@op/sense/lib/utils';

import { useTranslations } from '@/lib/i18n';

import styles from './phaseVisuals.module.css';

const RESULTS = {
  funded: [
    {
      key: 'communityGarden',
      votes: 612,
      row: styles.resRow1,
      badge: styles.resBadge1,
    },
    {
      key: 'bikeLanes',
      votes: 541,
      row: styles.resRow2,
      badge: styles.resBadge2,
    },
    {
      key: 'parkLighting',
      votes: 487,
      row: styles.resRow3,
      badge: styles.resBadge3,
    },
  ],
} satisfies {
  funded: Array<{
    key: 'communityGarden' | 'bikeLanes' | 'parkLighting';
    votes: number;
    row?: string;
    badge?: string;
  }>;
};

export function PhaseVisualResults() {
  const t = useTranslations('decisions.createWizard.phaseVisuals');

  return (
    <>
      <Confetti />

      <div className={styles.resCard}>
        <span className={cn(styles.serif, styles.resTitle)}>
          {t('fundedProjects')}
        </span>

        {RESULTS.funded.map((project) => (
          <div key={project.key} className={cn(styles.resRow, project.row)}>
            <div className={styles.resRowText}>
              <span className={styles.resRowName}>{t(project.key)}</span>
              <span className={styles.resRowVotes}>
                {t('voteCount', { count: project.votes })}
              </span>
            </div>
            <span className={cn(styles.resBadge, project.badge)}>
              {t('funded')}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function Confetti() {
  const a = styles.resConfettiA;
  const b = styles.resConfettiB;

  return (
    <svg
      className={styles.resConfetti}
      width="400"
      height="330"
      viewBox="0 0 400 330"
    >
      <g className={a}>
        <rect
          className={styles.resTeal}
          x="70"
          y="30"
          width="10"
          height="5"
          rx="2"
          transform="rotate(-25 75 32)"
        />
      </g>
      <g className={b}>
        <rect
          className={styles.resAmber}
          x="320"
          y="38"
          width="10"
          height="5"
          rx="2"
          transform="rotate(30 325 40)"
        />
      </g>
      <g className={b}>
        <circle className={styles.resAmber} cx="112" cy="20" r="3.5" />
      </g>
      <g className={a}>
        <circle className={styles.resViolet} cx="290" cy="18" r="3" />
      </g>
      <g className={a}>
        <rect
          className={styles.resViolet}
          x="196"
          y="16"
          width="9"
          height="4.5"
          rx="2"
          transform="rotate(15 200 18)"
        />
      </g>
      <g className={b}>
        <circle className={styles.resTeal} cx="350" cy="70" r="3.5" />
      </g>
      <g className={b}>
        <rect
          className={styles.resViolet}
          x="36"
          y="74"
          width="9"
          height="4.5"
          rx="2"
          transform="rotate(40 40 76)"
        />
      </g>
      <g className={a}>
        <circle className={styles.resTeal} cx="250" cy="36" r="2.5" />
      </g>
      <g className={b}>
        <circle className={styles.resTeal} cx="150" cy="40" r="2.5" />
      </g>
    </svg>
  );
}
