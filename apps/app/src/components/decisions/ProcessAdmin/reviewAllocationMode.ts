import type { PhaseRules } from '@op/api/encoders';
import { resolveReviewSettings } from '@op/common/client';

import type { ReviewsConfig } from './PhaseOptionsCard';

export const REVIEW_ALLOCATION_MODES = [
  'open',
  'evenly',
  'group',
  'groupEvenly',
  'manual',
] as const;

export type ReviewAllocationMode = (typeof REVIEW_ALLOCATION_MODES)[number];

const MODE_RULES = {
  open: { policy: 'full_coverage', scope: 'all' },
  evenly: { policy: 'single_reviewer', scope: 'all' },
  group: { policy: 'full_coverage', scope: 'by_category' },
  groupEvenly: { policy: 'single_reviewer', scope: 'by_category' },
  manual: { policy: 'none', scope: 'all' },
} satisfies Record<ReviewAllocationMode, PhaseRules['reviews']>;

export function getReviewAllocationMode(
  rules: PhaseRules,
  reviewsConfig: ReviewsConfig,
): ReviewAllocationMode {
  const { policy, scope } = resolveReviewSettings(
    { config: reviewsConfig, phases: [{ phaseId: 'phase', rules }] },
    'phase',
  );
  if (policy === 'none') {
    return 'manual';
  }
  if (scope === 'by_category') {
    return policy === 'single_reviewer' ? 'groupEvenly' : 'group';
  }
  return policy === 'single_reviewer' ? 'evenly' : 'open';
}

/** Choosing the saved mode restores the saved rules as they were stored, so it is not an edit. */
export function getModePatch(
  mode: ReviewAllocationMode,
  savedRules: PhaseRules,
  reviewsConfig: ReviewsConfig,
): PhaseRules {
  if (mode === getReviewAllocationMode(savedRules, reviewsConfig)) {
    return {
      reviews: {
        policy: savedRules.reviews?.policy,
        scope: savedRules.reviews?.scope,
      },
    };
  }
  return { reviews: MODE_RULES[mode] };
}
