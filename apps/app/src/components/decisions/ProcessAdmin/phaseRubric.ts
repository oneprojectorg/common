import type { RubricTemplateSchema } from '../rubricTemplate';

/** The one place the rubric meets updatePhase: a review form, with the id of the phase's form row once it has one. */
export function toPhaseRubricInput({
  rubric,
  formSchemaId,
}: {
  rubric: RubricTemplateSchema;
  formSchemaId: string | null | undefined;
}) {
  return {
    type: 'review' as const,
    ...(formSchemaId && { id: formSchemaId }),
    schema: rubric,
  };
}
