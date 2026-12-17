import { templateCollectsLocation } from './templateLocation';
import type { FormJsonSchema } from './types';

/**
 * Client validation only: for a location-collecting template the category is
 * auto-derived from the pin's council district on the server
 * (`fillCategoryFromBoundary`). So the client must not block submit on a missing
 * category — it would be enforcing a value the user never supplies.
 *
 * Returns a relaxed copy with `category` removed from `required` and the
 * multi-select `minItems` dropped; category *validity* (the `oneOf` options) is
 * preserved, so a value the user did pick is still validated. Templates that do
 * not collect a location, or have no category field, are returned unchanged so
 * manual-category processes keep enforcing the requirement. Never mutates the
 * input — the original template is still used to render fields and build the
 * submit payload.
 */
export function relaxLocationCategoryRequirement(
  formSchema: FormJsonSchema,
): FormJsonSchema {
  const categorySchema = formSchema.properties?.category;

  if (!templateCollectsLocation(formSchema) || !categorySchema) {
    return formSchema;
  }

  const relaxedCategory = { ...categorySchema };
  delete relaxedCategory.minItems;

  return {
    ...formSchema,
    required: (formSchema.required ?? []).filter((key) => key !== 'category'),
    properties: { ...formSchema.properties, category: relaxedCategory },
  };
}
