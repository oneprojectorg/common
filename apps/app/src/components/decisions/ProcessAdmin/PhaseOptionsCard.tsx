'use client';

import type { PhaseRules } from '@op/api/encoders';
import {
  canEditProposals,
  hasOpenReviews,
  resolveReviewSettings,
} from '@op/common/client';
import { Switch } from '@op/sense/Switch';

import { useTranslations } from '@/lib/i18n';

import { ToggleRow } from '@/components/layout/split/form/ToggleRow';

import { SettingsCard } from './ProcessAdminPhaseSettings';
import type { AdminPhaseKind } from './adminPhaseKind';

type ReviewsConfig = Parameters<typeof resolveReviewSettings>[0]['config'];

type PhaseOption =
  | 'privateSubmissions'
  | 'editAfterSubmitting'
  | 'blindReview'
  | 'revisionRequests';

export function PhaseOptionsCard({
  kind,
  rules,
  reviewsConfig,
  disabled,
  onChange,
}: {
  kind: AdminPhaseKind;
  rules: PhaseRules;
  /** The process-wide review settings older decisions keep; a review rule the phase leaves unset falls back to them. */
  reviewsConfig: ReviewsConfig;
  disabled: boolean;
  onChange: (patch: PhaseRules) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const options = getPhaseOptions(kind);

  if (options.length === 0) {
    return null;
  }

  return (
    <SettingsCard title={t('phaseOptionsTitle')} contentClassName="gap-4">
      {options.map((option) => (
        <ToggleRow
          key={option}
          label={t(`phaseOption.${option}`)}
          description={t(`phaseOption.${option}Description`)}
          className="items-start py-0"
        >
          <Switch
            checked={isOptionOn(rules, option, reviewsConfig)}
            disabled={disabled}
            onCheckedChange={(on) => onChange(getOptionPatch(option, on))}
          />
        </ToggleRow>
      ))}
    </SettingsCard>
  );
}

function getPhaseOptions(kind: AdminPhaseKind): PhaseOption[] {
  switch (kind) {
    case 'Collect':
    case 'Develop':
      return ['privateSubmissions', 'editAfterSubmitting'];
    case 'Review':
      return ['blindReview', 'revisionRequests'];
    case 'Vote':
    case 'Results':
      return [];
  }
}

function isOptionOn(
  rules: PhaseRules,
  option: PhaseOption,
  reviewsConfig: ReviewsConfig,
): boolean {
  switch (option) {
    case 'privateSubmissions':
      return rules.proposals?.defaults?.hidden ?? false;
    case 'editAfterSubmitting':
      return canEditProposals({ rules });
    case 'blindReview':
      return !hasOpenReviews({ rules });
    case 'revisionRequests':
      return resolveReviewSettings(
        { config: reviewsConfig, phases: [{ phaseId: 'phase', rules }] },
        'phase',
      ).allowRevisions;
  }
}

function getOptionPatch(option: PhaseOption, on: boolean): PhaseRules {
  switch (option) {
    case 'privateSubmissions':
      return { proposals: { defaults: { hidden: on || undefined } } };
    case 'editAfterSubmitting':
      return { proposals: { edit: on || undefined } };
    case 'blindReview':
      return { reviews: { openReviews: on ? undefined : true } };
    case 'revisionRequests':
      return { reviews: { allowRevisions: on } };
  }
}
