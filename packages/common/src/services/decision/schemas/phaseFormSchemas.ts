import { formSchemas } from '@op/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

import { schemaRefSchema } from '../../../schemaMapping/schema';
import { instancePhaseRefSchema } from './instance';
import { proposalSchema } from './proposal';

export const getPhaseFormSchemasInputSchema = instancePhaseRefSchema.extend({
  type: schemaRefSchema.shape.type.extract(['proposal']),
});

export type GetPhaseFormSchemasInput = z.infer<
  typeof getPhaseFormSchemasInputSchema
>;

const formSchemaRowSchema = createSelectSchema(formSchemas);

/** One form of a phase in `updatePhase`. No `id` creates the form row; an `id` changes it. */
export const phaseFormSchemaInputSchema = z.object({
  id: formSchemaRowSchema.shape.id.optional(),
  // Omitted: a create stores the default name, an update keeps the stored one.
  name: z
    .string()
    .trim()
    .min(1)
    .pipe(formSchemaRowSchema.shape.name)
    .optional(),
  schema: proposalSchema.shape.proposalTemplate.unwrap().unwrap(),
});

export type PhaseFormSchemaInput = z.infer<typeof phaseFormSchemaInputSchema>;
