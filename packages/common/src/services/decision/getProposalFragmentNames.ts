import { getFormSchemaFieldOrder } from './getFormSchemaFieldOrder';
import type { FormJsonSchema } from './types';

/**
 * Derives the collaboration document fragment names to read server-side from a proposal template schema.
 *
 * When no template is provided, falls back to `['default']` for backward
 * compatibility with legacy single-fragment documents.
 */
export function getProposalFragmentNames(formSchema: FormJsonSchema): string[] {
  const properties = formSchema.properties;

  if (!properties || Object.keys(properties).length === 0) {
    return ['default'];
  }

  const { all } = getFormSchemaFieldOrder(formSchema);
  const fragments: string[] = [];

  for (const key of all) {
    if (properties[key]) {
      fragments.push(key);
    }
  }

  return fragments.length > 0 ? fragments : ['default'];
}
