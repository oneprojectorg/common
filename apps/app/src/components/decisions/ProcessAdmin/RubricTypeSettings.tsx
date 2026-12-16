'use client';

import { useId } from 'react';

import type { TranslationKey } from '@/lib/i18n';

import { SingleSelectCriterionConfig } from '../ProcessBuilder/stepContent/rubric/RubricCriterionCard';
import {
  type CriterionView,
  type RubricTemplateSchema,
  type RubricUpdate,
  getCriterionMaxPoints,
  setRatingMaximum,
  setSelectOptions,
  updateScoreLabel,
} from '../rubricTemplate';
import {
  AdminFieldErrors,
  CHOICE_ERRORS,
  pickErrors,
} from './AdminFieldErrors';
import { RubricRatingSettings } from './RubricRatingSettings';

/** What the field's type needs set: a rating's scale, or a choice's options. */
export function RubricTypeSettings({
  criterion,
  savedRubric,
  errors,
  onChange,
}: {
  criterion: CriterionView;
  /** The form as the phase saved it, whose scale and labels a rating can return to. */
  savedRubric: RubricTemplateSchema;
  /** The field's errors once a save attempt revealed them; the choices' are shown here. */
  errors?: readonly TranslationKey[];
  onChange: (update: RubricUpdate) => void;
}) {
  const errorId = useId();
  const choiceErrors = pickErrors(errors, CHOICE_ERRORS);
  const hasChoiceErrors = Boolean(choiceErrors?.length);

  switch (criterion.criterionType) {
    case 'scored':
      return (
        <RubricRatingSettings
          criterion={criterion}
          savedMaximum={getCriterionMaxPoints(savedRubric, criterion.id)}
          onMaximumChange={(maximum) =>
            onChange((current) =>
              setRatingMaximum(current, criterion.id, maximum, savedRubric),
            )
          }
          onScoreLabelChange={(score, label) =>
            onChange((current) =>
              updateScoreLabel(current, criterion.id, score, label),
            )
          }
        />
      );
    case 'single_select':
      return (
        <div
          data-field-error={hasChoiceErrors || undefined}
          className="flex flex-col gap-3"
        >
          <SingleSelectCriterionConfig
            criterion={criterion}
            errorId={hasChoiceErrors ? errorId : undefined}
            marksEmptyInvalid={Boolean(
              choiceErrors?.includes(
                'decisions.processBuilder.optionsEmptyError',
              ),
            )}
            onUpdateOptions={(options) =>
              onChange((current) =>
                setSelectOptions(current, criterion.id, options),
              )
            }
          />
          <AdminFieldErrors id={errorId} errors={choiceErrors} />
        </div>
      );
    default:
      return null;
  }
}
