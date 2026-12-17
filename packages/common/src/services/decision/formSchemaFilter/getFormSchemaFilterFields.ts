import type { JSONSchema7, JSONSchema7Definition } from 'json-schema';

import type { FormJsonSchema, XFormatPropertySchema } from '../types';
import type { FormSchemaFilterField } from './schemas';

/**
 * One filter field for each property of `formSchema` that carries choice
 * options (`oneOf` consts), in form order.
 */
export function getFormSchemaFilterFields(
  formSchema: FormJsonSchema,
): FormSchemaFilterField[] {
  const properties = formSchema.properties ?? {};

  return getPropertyKeysInFormOrder(formSchema).flatMap((key) => {
    const property = properties[key];
    if (!property) {
      return [];
    }
    const multiple = isMultipleChoice(property);
    const options = getChoiceOptions(
      multiple && isSchemaObject(property.items) ? property.items : property,
    );
    if (options.length === 0) {
      return [];
    }
    return [
      {
        key,
        title: getNonEmptyString(property.title) ?? key,
        multiple,
        options,
      },
    ];
  });
}

function isMultipleChoice(property: XFormatPropertySchema): boolean {
  const { type } = property;
  return type === 'array' || (Array.isArray(type) && type.includes('array'));
}

function getChoiceOptions(
  carrier: JSONSchema7,
): FormSchemaFilterField['options'] {
  const seen = new Set<string | number>();

  return (carrier.oneOf ?? []).flatMap((entry) => {
    if (!isSchemaObject(entry)) {
      return [];
    }
    const value = entry.const;
    if (typeof value !== 'string' && typeof value !== 'number') {
      return [];
    }
    if (seen.has(value)) {
      return [];
    }
    seen.add(value);
    return [{ value, label: getNonEmptyString(entry.title) ?? String(value) }];
  });
}

/** `x-field-order` first, then the properties it does not list. */
function getPropertyKeysInFormOrder(formSchema: FormJsonSchema): string[] {
  const propertyKeys = Object.keys(formSchema.properties ?? {});
  const ordered = (formSchema['x-field-order'] ?? []).filter((key) =>
    propertyKeys.includes(key),
  );
  return [...new Set([...ordered, ...propertyKeys])];
}

function isSchemaObject(
  definition: JSONSchema7Definition | JSONSchema7Definition[] | undefined,
): definition is JSONSchema7 {
  return (
    typeof definition === 'object' &&
    definition !== null &&
    !Array.isArray(definition)
  );
}

function getNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}
