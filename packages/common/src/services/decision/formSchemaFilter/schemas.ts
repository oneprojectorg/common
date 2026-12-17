import { z } from 'zod';

const FORM_SCHEMA_FILTER_MAX_FIELDS = 50;
const FORM_SCHEMA_FILTER_MAX_VALUES_PER_FIELD = 100;
const FORM_SCHEMA_FILTER_MAX_KEY_LENGTH = 200;
const FORM_SCHEMA_FILTER_MAX_STRING_VALUE_LENGTH = 200;

/** An option value keeps its JSON type: a choice id is a string, a score is a number. */
export const formSchemaFilterValueSchema = z.union([
  z.string().min(1).max(FORM_SCHEMA_FILTER_MAX_STRING_VALUE_LENGTH),
  z.number(),
]);

export type FormSchemaFilterValue = z.infer<typeof formSchemaFilterValueSchema>;

/** `fieldKey -> values`. ANY of the values inside one field, AND between fields. */
export const formSchemaFilterSchema = z
  .record(
    z.string().min(1).max(FORM_SCHEMA_FILTER_MAX_KEY_LENGTH),
    z
      .array(formSchemaFilterValueSchema)
      .min(1)
      .max(FORM_SCHEMA_FILTER_MAX_VALUES_PER_FIELD),
  )
  .refine(
    (filter) => Object.keys(filter).length <= FORM_SCHEMA_FILTER_MAX_FIELDS,
    {
      message: `A filter can have at most ${FORM_SCHEMA_FILTER_MAX_FIELDS} fields`,
    },
  );

export type FormSchemaFilter = z.infer<typeof formSchemaFilterSchema>;

const formSchemaFilterOptionSchema = z.object({
  value: formSchemaFilterValueSchema,
  label: z.string(),
});

const formSchemaFilterFieldSchema = z.object({
  key: z.string(),
  title: z.string(),
  multiple: z.boolean(),
  options: z.array(formSchemaFilterOptionSchema),
});

export type FormSchemaFilterField = z.infer<typeof formSchemaFilterFieldSchema>;

const formSchemaFilterFieldCountsSchema = formSchemaFilterFieldSchema.extend({
  options: z.array(
    formSchemaFilterOptionSchema.extend({
      count: z.number().int().nonnegative(),
    }),
  ),
});

export type FormSchemaFilterFieldCounts = z.infer<
  typeof formSchemaFilterFieldCountsSchema
>;

export const formSchemaFilterFieldsSchema = z.object({
  fields: z.array(formSchemaFilterFieldCountsSchema),
});

export type FormSchemaFilterFields = z.infer<
  typeof formSchemaFilterFieldsSchema
>;
