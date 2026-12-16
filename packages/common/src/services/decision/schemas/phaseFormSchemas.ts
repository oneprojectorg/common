import { formSchemas } from '@op/db/schema';
import { logger } from '@op/logging';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

import { schemaRefSchema } from '../../../schemaMapping/schema';
import type { FormJsonSchema } from '../types';
import { instancePhaseRefSchema } from './instance';

export const getPhaseFormSchemasInputSchema = instancePhaseRefSchema.extend({
  // Absent returns every form of the phase: the proposal form, then the review form.
  type: schemaRefSchema.shape.type.optional(),
});

export type GetPhaseFormSchemasInput = z.infer<
  typeof getPhaseFormSchemasInputSchema
>;

const formSchemaRowSchema = createSelectSchema(formSchemas);

const formJsonSchemaSchema = z.custom<FormJsonSchema>(
  (value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value),
);

/**
 * Probe schema — not enforced. We log when a rubric drifts from this shape so
 * we hear about bad data without breaking the response.
 */
const reviewFormJsonSchemaProbe = z
  .object({
    type: z.literal('object'),
    properties: z
      .record(
        z.string(),
        z
          .object({
            type: z.string().optional(),
            'x-format': z.string().optional(),
          })
          .passthrough(),
      )
      .optional(),
    'x-field-order': z.array(z.string()).optional(),
  })
  .passthrough();

/** A form schema read as a review form: logs a rubric that drifts from the probe. */
export const reviewFormJsonSchemaSchema = formJsonSchemaSchema.transform(
  (data) => {
    const result = reviewFormJsonSchemaProbe.safeParse(data);
    if (!result.success) {
      logger.error('reviewFormSchema did not match expected shape', {
        issues: result.error.issues,
      });
    }
    return data;
  },
);

export const phaseFormSchemaSchema = z.object({
  // Null when the schema comes from the instance or process, not a row.
  id: formSchemaRowSchema.shape.id.nullable(),
  name: formSchemaRowSchema.shape.name.nullable(),
  type: schemaRefSchema.shape.type,
  schema: formJsonSchemaSchema,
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
  schema: formJsonSchemaSchema,
});

const reviewFormEntrySchema = phaseFormSchemaEntrySchema.extend({
  type: z.literal('review'),
  schema: reviewFormJsonSchemaSchema,
});

export const phaseFormSchemaInputSchema = z.discriminatedUnion('type', [
  proposalFormEntrySchema,
  reviewFormEntrySchema,
]);

export type PhaseFormSchemaInput = z.infer<typeof phaseFormSchemaInputSchema>;

const formSchemaLinkFields = { formSchemaId: formSchemaRowSchema.shape.id };

/** A link of a phase to a form row, with the form the row holds. */
export const phaseFormSchemaLinkSchema = z.discriminatedUnion('type', [
  proposalFormEntrySchema
    .pick({ type: true, schema: true })
    .extend(formSchemaLinkFields),
  reviewFormEntrySchema
    .pick({ type: true, schema: true })
    .extend(formSchemaLinkFields),
]);

export type PhaseFormSchemaLink = z.infer<typeof phaseFormSchemaLinkSchema>;
