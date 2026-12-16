'use client';

import { Field, FieldLabel, FieldLegend, FieldSet } from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { CriterionView } from '../reviewFormSchema';

const RATING_MAXIMUMS = [3, 5, 7, 10];
const END_LABEL_MAX_LENGTH = 50;

/** How far a rating goes, and what its two ends mean. */
export function RubricRatingSettings({
  criterion,
  savedMaximum,
  onMaximumChange,
  onScoreLabelChange,
}: {
  criterion: CriterionView;
  /** The maximum the phase has saved. Omit for a rating not saved yet. */
  savedMaximum?: number;
  onMaximumChange: (maximum: number) => void;
  onScoreLabelChange: (score: number, label: string) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const id = useId();
  const maximum = criterion.maxPoints ?? criterion.scoreLabels.length;
  // A saved maximum outside the offered ones stays listed, so it can be chosen again.
  const maximums = [
    ...new Set([
      ...RATING_MAXIMUMS,
      ...(savedMaximum == null ? [] : [savedMaximum]),
      maximum,
    ]),
  ].sort((a, b) => a - b);

  return (
    <FieldSet className="mt-3 gap-3">
      <FieldLegend className="mb-0">{t('rubricRatingScale')}</FieldLegend>
      <RadioGroup
        value={String(maximum)}
        onValueChange={(value) => {
          const next = maximums.find((option) => String(option) === value);
          if (next) {
            onMaximumChange(next);
          }
        }}
        className="flex flex-row flex-wrap gap-2"
      >
        {maximums.map((option) => (
          <OptionBox
            key={option}
            width="hug"
            htmlFor={`${id}-max-${option}`}
            control={
              <RadioGroupItem
                id={`${id}-max-${option}`}
                value={String(option)}
              />
            }
            label={t('rubricRatingRange', { max: option })}
            className="bg-background px-3 py-1.5"
          />
        ))}
      </RadioGroup>
      <div className="grid grid-cols-2 items-start gap-3">
        <Field>
          <FieldLabel htmlFor={`${id}-low`}>
            {t('rubricRatingMeans', { score: 1 })}
          </FieldLabel>
          <Input
            id={`${id}-low`}
            value={criterion.scoreLabels[0] ?? ''}
            maxLength={END_LABEL_MAX_LENGTH}
            dir="auto"
            placeholder={t('rubricRatingLowPlaceholder')}
            className="bg-background"
            onChange={(event) => onScoreLabelChange(1, event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-high`}>
            {t('rubricRatingMeans', { score: maximum })}
          </FieldLabel>
          <Input
            id={`${id}-high`}
            value={criterion.scoreLabels[maximum - 1] ?? ''}
            maxLength={END_LABEL_MAX_LENGTH}
            dir="auto"
            placeholder={t('rubricRatingHighPlaceholder')}
            className="bg-background"
            onChange={(event) =>
              onScoreLabelChange(maximum, event.target.value)
            }
          />
        </Field>
      </div>
    </FieldSet>
  );
}
