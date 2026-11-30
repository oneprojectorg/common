'use client';

import { canEditProposals, hasOpenReviews } from '@op/common/client';
import { Card, CardContent, CardHeader, CardTitle } from '@op/sense/Card';
import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import { Switch } from '@op/sense/Switch';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { AdminPhaseKind } from './adminPhaseKind';
import type { PhaseRules } from './usePhaseDraft';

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
  rules: PhaseRules;
  disabled: boolean;
  onChange: (patch: PhaseRules) => void;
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
            checked={isOptionOn(rules, option)}
            disabled={disabled}
            onCheckedChange={(on) => onChange(getOptionPatch(option, on))}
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

/** A patch over the stored rules; an option switched to its unset meaning removes the rule. */
function getOptionPatch(option: PhaseOption, on: boolean): PhaseRules {
  switch (option) {
    case 'privateSubmissions':
      return { proposals: { defaults: { hidden: on || undefined } } };
    case 'editAfterSubmitting':
      return { proposals: { edit: on || undefined } };
    case 'blindReview':
      return { reviews: { openReviews: on ? undefined : true } };
    case 'revisionRequests':
      return { reviews: { allowRevisions: on || undefined } };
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
