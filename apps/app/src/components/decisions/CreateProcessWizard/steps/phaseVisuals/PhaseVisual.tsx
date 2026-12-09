'use client';

import { cn } from '@op/sense/lib/utils';
import { type ComponentType, useEffect, useRef } from 'react';

import type { WizardPhase } from '../../types';
import { PhaseVisualBuild } from './PhaseVisualBuild';
import { PhaseVisualCollect } from './PhaseVisualCollect';
import { PhaseVisualResults } from './PhaseVisualResults';
import { PhaseVisualReview } from './PhaseVisualReview';
import { PhaseVisualVote } from './PhaseVisualVote';

import styles from './phaseVisuals.module.css';

type PhaseKind = WizardPhase['kind'];

const STAGE_WIDTH = 400;
const STAGE_HEIGHT = 300;

const VISUALS: Record<PhaseKind, { Visual: ComponentType; tone?: string }> = {
  submissions: { Visual: PhaseVisualCollect, tone: styles.collect },
  review: { Visual: PhaseVisualReview, tone: styles.review },
  develop: { Visual: PhaseVisualBuild, tone: styles.build },
  voting: { Visual: PhaseVisualVote, tone: styles.vote },
  results: { Visual: PhaseVisualResults, tone: styles.results },
};

/**
 * Decorative: the phase card's own text already says what the phase does, so
 * the illustration stays out of the accessibility tree.
 */
export function PhaseVisual({
  kind,
  className,
}: {
  kind: PhaseKind;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { Visual, tone } = VISUALS[kind];

  useEffect(() => {
    const root = ref.current;

    if (!root) {
      return;
    }

    const resize = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        const scale = Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT);

        root.style.setProperty('--pv-scale', String(scale));
      }
    });

    const visibility = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        root.toggleAttribute('data-paused', !entry.isIntersecting);
      }
    });

    resize.observe(root);
    visibility.observe(root);

    return () => {
      resize.disconnect();
      visibility.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden
      className={cn(
        styles.root,
        tone,
        'relative w-full overflow-hidden',
        className,
      )}
    >
      <div className={styles.stage}>
        <div className={styles.art}>
          <Visual />
        </div>
      </div>
    </div>
  );
}
