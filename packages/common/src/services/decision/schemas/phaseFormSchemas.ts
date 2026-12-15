import { formSchemas } from '@op/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

import { schemaRefSchema } from '../../../schemaMapping/schema';
import { instancePhaseRefSchema } from './instance';
import { proposalSchema } from './proposal';
import { rubricTemplateSchema } from './reviews';

export const getPhaseFormSchemasInputSchema = instancePhaseRefSchema.extend({
  type: schemaRefSchema.shape.type,
});

export type GetPhaseFormSchemasInput = z.infer<
  typeof getPhaseFormSchemasInputSchema
>;

const formSchemaRowSchema = createSelectSchema(formSchemas);

const phaseFormSchemaEntrySchema = z.object({
  id: formSchemaRowSchema.shape.id.optional(),
  name: z
    .string()
    .trim()
    .min(1)
    .pipe(formSchemaRowSchema.shape.name)
    .optional(),
});

export const phaseFormSchemaInputSchema = z.union([
  phaseFormSchemaEntrySchema.extend({
    // Absent means a proposal form.
    type: schemaRefSchema.shape.type.extract(['proposal']).default('proposal'),
    schema: proposalSchema.shape.proposalTemplate.unwrap().unwrap(),
  }),
  phaseFormSchemaEntrySchema.extend({
    type: schemaRefSchema.shape.type.extract(['review']),
    schema: rubricTemplateSchema,
  }),
]);

export type PhaseFormSchemaInput = z.infer<typeof phaseFormSchemaInputSchema>;
