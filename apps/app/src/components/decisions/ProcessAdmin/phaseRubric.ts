import type { DecisionPhase } from '@op/api/encoders';

import {
  type RubricTemplateSchema,
  createEmptyRubricTemplate,
} from '../rubricTemplate';

/** A phase without its own rubric is reviewed against the process-wide one. */
export function getPhaseRubric({
  phase,
  processRubric,
}: {
  phase: DecisionPhase;
  processRubric: RubricTemplateSchema | undefined;
}): RubricTemplateSchema {
  return phase.rubricTemplate ?? processRubric ?? createEmptyRubricTemplate();
}

/** The one place the rubric meets updatePhase, so moving it to its own storage changes only this. */
export function toPhaseRubricInput(rubric: RubricTemplateSchema) {
  return { rubricTemplate: rubric };
}
