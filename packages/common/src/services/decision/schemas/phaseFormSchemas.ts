import { formSchemas } from '@op/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

import { schemaRefSchema } from '../../../schemaMapping/schema';
import type { ProposalTemplateSchema } from '../types';
import { instancePhaseRefSchema } from './instance';
import { rubricTemplateSchema } from './reviews';

export const getPhaseFormSchemasInputSchema = instancePhaseRefSchema.extend({
  // Absent returns every form of the phase: the proposal form, then the review form.
  type: schemaRefSchema.shape.type.optional(),
});

export type GetPhaseFormSchemasInput = z.infer<
  typeof getPhaseFormSchemasInputSchema
>;

const formSchemaRowSchema = createSelectSchema(formSchemas);

const proposalFormJsonSchema = z.custom<ProposalTemplateSchema>(
  (value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value),
);

export const phaseFormSchemaSchema = z.object({
  // Null when the schema comes from the instance or process, not a row.
  id: formSchemaRowSchema.shape.id.nullable(),
  name: formSchemaRowSchema.shape.name.nullable(),
  type: schemaRefSchema.shape.type,
  schema: proposalFormJsonSchema,
});

export type PhaseFormSchema = z.infer<typeof phaseFormSchemaSchema>;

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
  type: z.literal('proposal'),
  schema: proposalFormJsonSchema,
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
