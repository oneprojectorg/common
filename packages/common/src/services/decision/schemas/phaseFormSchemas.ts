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

export const getEffectiveProposalFormInputSchema = instancePhaseRefSchema;

export type GetEffectiveProposalFormInput = z.infer<
  typeof getEffectiveProposalFormInputSchema
>;

const formSchemaRowSchema = createSelectSchema(formSchemas);

export const phaseFormSchemaInputSchema = z.object({
  id: formSchemaRowSchema.shape.id.optional(),
  name: z
    .string()
    .trim()
    .min(1)
    .pipe(formSchemaRowSchema.shape.name)
    .optional(),
  schema: proposalSchema.shape.proposalTemplate.unwrap().unwrap(),
});

export type PhaseFormSchemaInput = z.infer<typeof phaseFormSchemaInputSchema>;
