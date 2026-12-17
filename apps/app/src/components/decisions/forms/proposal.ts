import {
  type FormJsonSchema,
  SYSTEM_FIELD_KEYS,
  type XFormat,
  getFormSchemaFieldOrder,
} from '@op/common/client';

import type { FieldDescriptor } from './types';

const REQUIRED_SYSTEM_FIELDS = new Set(['title']);
const DEFAULT_X_FORMAT: XFormat = 'short-text';

/**
 * Compiles a proposal template into field descriptors for rendering.
 * Resolves `x-format` on each property and tags system fields (title, category, budget).
 */
export function compileProposalSchema(
  formSchema: FormJsonSchema,
): FieldDescriptor[] {
  const formSchemaProperties = formSchema.properties ?? {};

  for (const key of REQUIRED_SYSTEM_FIELDS) {
    if (!formSchemaProperties[key]) {
      console.error(`[compileProposalSchema] Missing system field "${key}"`);
    }
  }

  const { all } = getFormSchemaFieldOrder(formSchema);
  const requiredSet = new Set(formSchema.required ?? []);

  return all.flatMap((key): FieldDescriptor[] => {
    const propSchema = formSchemaProperties[key];
    if (!propSchema) {
      return [];
    }
    return [
      {
        key,
        format: propSchema['x-format'] ?? DEFAULT_X_FORMAT,
        isSystem: SYSTEM_FIELD_KEYS.has(key),
        required: requiredSet.has(key),
        schema: propSchema,
      },
    ];
  });
}
