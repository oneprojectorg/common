'use client';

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
import { RubricRatingSettings } from './RubricRatingSettings';

/** What the field's type needs set: a rating's scale, or a choice's options. */
export function RubricTypeSettings({
  criterion,
  savedRubric,
  onChange,
}: {
  criterion: CriterionView;
  /** The form as the phase saved it, whose scale and labels a rating can return to. */
  savedRubric: RubricTemplateSchema;
  onChange: (update: RubricUpdate) => void;
}) {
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
        <SingleSelectCriterionConfig
          criterion={criterion}
          onUpdateOptions={(options) =>
            onChange((current) =>
              setSelectOptions(current, criterion.id, options),
            )
          }
        />
      );
    default:
      return null;
  }
}
