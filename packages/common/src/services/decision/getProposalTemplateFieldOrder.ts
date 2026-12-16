import type { ProposalTemplateSchema } from './types';

/** Property keys that get special UI treatment (rendered in the header, not as dynamic fields). */
export const SYSTEM_FIELD_KEYS = new Set(['title', 'budget', 'category']);

export interface ProposalTemplateFieldOrder {
  system: string[];
  rest: string[];
  all: string[];
}

/**
 * Returns template field keys in the order participants see them, also
 * partitioned into system and user-defined fields.
 *
 * `all` puts `title` first, then follows `x-field-order`, then any
 * remaining properties. A budget or category missing from `x-field-order`
 * takes the place older templates gave it: budget right after the title,
 * category right after the budget.
 */
export function getProposalTemplateFieldOrder(
  proposalTemplate: ProposalTemplateSchema,
): ProposalTemplateFieldOrder {
  const properties = proposalTemplate.properties;

  if (!properties || Object.keys(properties).length === 0) {
    return { system: [], rest: [], all: [] };
  }

  const ordered = [
    ...new Set(
      (proposalTemplate['x-field-order'] ?? []).filter(
        (key) => key !== 'title' && properties[key],
      ),
    ),
  ];

  let previousSystemKey: string | undefined;
  for (const key of SYSTEM_FIELD_KEYS) {
    if (key !== 'title' && properties[key] && !ordered.includes(key)) {
      const index = previousSystemKey ? ordered.indexOf(previousSystemKey) : -1;
      ordered.splice(index + 1, 0, key);
    }
    if (properties[key]) {
      previousSystemKey = key;
    }
  }

  for (const key of Object.keys(properties)) {
    if (key !== 'title' && !ordered.includes(key)) {
      ordered.push(key);
    }
  }

  const all = properties.title ? ['title', ...ordered] : ordered;

  return {
    system: [...SYSTEM_FIELD_KEYS].filter((key) => properties[key]),
    rest: all.filter((key) => !SYSTEM_FIELD_KEYS.has(key)),
    all,
  };
}
