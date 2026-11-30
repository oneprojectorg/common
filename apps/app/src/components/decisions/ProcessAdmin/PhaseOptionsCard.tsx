'use client';

import type { DecisionPhase } from '@op/api/encoders';
import { canEditProposals, hasOpenReviews } from '@op/common/client';
import { Card, CardContent, CardHeader, CardTitle } from '@op/sense/Card';
import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import { Switch } from '@op/sense/Switch';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { AdminPhaseKind } from './adminPhaseKind';

type PhaseRules = NonNullable<DecisionPhase['rules']>;

type PhaseOption =
  | 'privateSubmissions'
  | 'editAfterSubmitting'
  | 'blindReview'
  | 'revisionRequests';

export function PhaseOptionsCard({
  kind,
  rules,
  disabled,
  onChange,
}: {
  kind: AdminPhaseKind;
  rules: DecisionPhase['rules'];
  disabled: boolean;
  onChange: (rules: PhaseRules) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const options = getPhaseOptions(kind);

  if (options.length === 0) {
    return null;
  }

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="text-label">{t('phaseOptionsTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {options.map((option) => (
          <OptionRow
            key={option}
            title={t(`phaseOption.${option}`)}
            description={t(`phaseOption.${option}Description`)}
            checked={isOptionOn(rules ?? {}, option)}
            disabled={disabled}
            onCheckedChange={(on) =>
              onChange(setOption(rules ?? {}, option, on))
            }
          />
        ))}
      </CardContent>
    </Card>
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

function isOptionOn(rules: PhaseRules, option: PhaseOption): boolean {
  switch (option) {
    case 'privateSubmissions':
      return rules.proposals?.defaults?.hidden ?? false;
    case 'editAfterSubmitting':
      return canEditProposals({ rules });
    case 'blindReview':
      return !hasOpenReviews({ rules });
    case 'revisionRequests':
      return rules.reviews?.allowRevisions ?? false;
  }
}

function setOption(
  rules: PhaseRules,
  option: PhaseOption,
  on: boolean,
): PhaseRules {
  switch (option) {
    case 'privateSubmissions':
      return {
        ...rules,
        proposals: {
          ...rules.proposals,
          defaults: { ...rules.proposals?.defaults, hidden: on },
        },
      };
    case 'editAfterSubmitting':
      return { ...rules, proposals: { ...rules.proposals, edit: on } };
    case 'blindReview':
      return { ...rules, reviews: { ...rules.reviews, openReviews: !on } };
    case 'revisionRequests':
      return { ...rules, reviews: { ...rules.reviews, allowRevisions: on } };
  }
}

function OptionRow({
  title,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  const descriptionId = useId();

  return (
    <Field orientation="horizontal" className="items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <FieldLabel htmlFor={id}>{title}</FieldLabel>
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      </div>
      <Switch
        id={id}
        aria-describedby={descriptionId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </Field>
  );
}
