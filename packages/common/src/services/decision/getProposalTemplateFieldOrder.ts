import type { ProposalTemplateSchema } from './types';

/** Property keys that get special UI treatment (rendered in the header, not as dynamic fields). */
export const SYSTEM_FIELD_KEYS = new Set(['title', 'budget', 'category']);

export interface ProposalTemplateFieldOrder {
  /** Every field key in the order participants see them. */
  all: string[];
  /** The user-defined field keys, in the same order. */
  rest: string[];
}

/**
 * Returns template field keys in the order participants see them.
 *
 * `title` comes first, then `x-field-order`, then any remaining properties.
 * A budget or category missing from `x-field-order` takes the place older
 * templates gave it: budget right after the title, category right after the
 * budget.
 */
export function getProposalTemplateFieldOrder(
  proposalTemplate: ProposalTemplateSchema,
): ProposalTemplateFieldOrder {
  const properties = proposalTemplate.properties ?? {};
  const isOrderable = (key: string) => key !== 'title' && !!properties[key];

  const ordered = [
    ...new Set((proposalTemplate['x-field-order'] ?? []).filter(isOrderable)),
  ];

  let previousSystemKey: string | undefined;
  for (const key of SYSTEM_FIELD_KEYS) {
    if (isOrderable(key) && !ordered.includes(key)) {
      const index = previousSystemKey ? ordered.indexOf(previousSystemKey) : -1;
      ordered.splice(index + 1, 0, key);
    }
    if (properties[key]) {
      previousSystemKey = key;
    }
  }

  for (const key of Object.keys(properties)) {
    if (isOrderable(key) && !ordered.includes(key)) {
      ordered.push(key);
    }
  }

  const all = properties.title ? ['title', ...ordered] : ordered;

  return {
    all,
    rest: all.filter((key) => !SYSTEM_FIELD_KEYS.has(key)),
  };
}
