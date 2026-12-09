import { cn } from '@op/sense/lib/utils';

import { useTranslations } from '@/lib/i18n';

import styles from './phaseVisuals.module.css';

const BUILD = {
  ideas: [
    { key: 'gardenOnElm', card: styles.buildIdea1, line: styles.w80 },
    { key: 'rooftopBeds', card: styles.buildIdea2, line: styles.w70 },
    { key: 'seedLibrary', card: styles.buildIdea3, line: styles.w85 },
  ],
  links: [
    'M84 92 C 84 130, 200 120, 200 158',
    'M200 92 V158',
    'M316 92 C 316 130, 200 120, 200 158',
  ],
} satisfies {
  ideas: Array<{
    key: 'gardenOnElm' | 'rooftopBeds' | 'seedLibrary';
    card?: string;
    line?: string;
  }>;
  links: string[];
};

export function PhaseVisualBuild() {
  const t = useTranslations('decisions.createWizard.phaseVisuals');

  return (
    <>
      <svg
        className={styles.buildLines}
        width="400"
        height="330"
        viewBox="0 0 400 330"
      >
        {BUILD.links.map((d) => (
          <path key={d} className={styles.buildLine} pathLength={1} d={d} />
        ))}
      </svg>

      {BUILD.ideas.map((idea) => (
        <div key={idea.key} className={cn(styles.buildIdea, idea.card)}>
          {t(idea.key)}
          <div
            className={cn(styles.skeleton, styles.buildIdeaLine, idea.line)}
          />
        </div>
      ))}

      <div className={styles.buildCard}>
        <span className={cn(styles.pill, styles.buildChip)}>
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 3v6a6 6 0 0 0 6 6h0a6 6 0 0 1 6 6" />
            <path d="M18 3v6a6 6 0 0 1-6 6" />
          </svg>
          {t('combinedFrom', { count: BUILD.ideas.length })}
        </span>
        <span className={cn(styles.serif, styles.buildTitle)}>
          {t('neighborhoodGardens')}
        </span>
        <div className={cn(styles.skeleton, styles.buildText, styles.w100)} />
        <div className={cn(styles.skeleton, styles.buildText, styles.w65)} />
      </div>
    </>
  );
}
