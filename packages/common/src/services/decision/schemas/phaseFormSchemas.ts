import { formSchemas } from '@op/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

import { schemaRefSchema } from '../../../schemaMapping/schema';
import { instancePhaseRefSchema } from './instance';
import { proposalTemplateSchema } from './proposal';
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

const proposalFormEntrySchema = phaseFormSchemaEntrySchema.extend({
  // Absent means a proposal form.
  type: z.literal('proposal').default('proposal'),
  schema: proposalTemplateSchema,
});

const reviewFormEntrySchema = phaseFormSchemaEntrySchema.extend({
  type: z.literal('review'),
  schema: rubricTemplateSchema,
});

export const phaseFormSchemaInputSchema = z.discriminatedUnion('type', [
  proposalFormEntrySchema,
  reviewFormEntrySchema,
]);

export type PhaseFormSchemaInput = z.infer<typeof phaseFormSchemaInputSchema>;
