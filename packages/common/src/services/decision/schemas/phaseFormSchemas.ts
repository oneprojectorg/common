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

/** Characters a proposal form field description may hold. */
export const PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH = 500;

/** Characters a rubric criterion description may hold. */
export const RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH = 250;

/**
 * Rejects a form whose field description is longer than `max`. Apply it to
 * write inputs only: a read must still decode a form stored before the cap.
 */
export const refineFieldDescriptions =
  (max: number) =>
  (form: Record<string, unknown>, ctx: z.RefinementCtx): void => {
    const { properties } = form;
    if (typeof properties !== 'object' || properties === null) {
      return;
    }

    for (const [key, field] of Object.entries(properties)) {
      const description =
        typeof field === 'object' && field !== null && 'description' in field
          ? field.description
          : undefined;
      if (typeof description === 'string' && description.length > max) {
        ctx.addIssue({
          code: 'custom',
          message: `The description of field "${key}" is longer than ${max} characters`,
          path: ['properties', key, 'description'],
        });
      }
    }
  };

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
  schema: formJsonSchemaSchema.superRefine(
    refineFieldDescriptions(PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH),
  ),
});

const reviewFormEntrySchema = phaseFormSchemaEntrySchema.extend({
  type: z.literal('review'),
  schema: reviewFormJsonSchemaSchema.superRefine(
    refineFieldDescriptions(RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH),
  ),
});

export const phaseFormSchemaInputSchema = z.discriminatedUnion('type', [
  proposalFormEntrySchema,
  reviewFormEntrySchema,
]);

export type PhaseFormSchemaInput = z.infer<typeof phaseFormSchemaInputSchema>;
