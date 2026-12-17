import { isMoneyFieldSchema } from './rubric/money';
import type { ProposalTemplateSchema } from './types';

/** Property keys that get special UI treatment (rendered in the header, not as dynamic fields). */
export const SYSTEM_FIELD_KEYS = new Set(['title', 'budget', 'category']);

export interface ProposalTemplateFieldOrder {
  all: string[];
  customKeys: string[];
}

/**
 * Title first, then `x-field-order`, then the remaining properties. A budget
 * or category missing from the order, or a budget without `x-format: money`,
 * goes after the title or the budget.
 */
export function getProposalTemplateFieldOrder(
  proposalTemplate: ProposalTemplateSchema,
): ProposalTemplateFieldOrder {
  const properties = proposalTemplate.properties ?? {};
  const has = (key: string) => Object.hasOwn(properties, key);
  const budget = has('budget') ? properties.budget : undefined;
  const isPinned = (key: string) =>
    key === 'title' ||
    (key === 'budget' && !!budget && !isMoneyFieldSchema(budget));
  const isOrderable = (key: string) => has(key) && !isPinned(key);

  const ordered = [
    ...new Set((proposalTemplate['x-field-order'] ?? []).filter(isOrderable)),
  ];

  let previousSystemKey: string | undefined;
  for (const key of SYSTEM_FIELD_KEYS) {
    if (key !== 'title' && has(key) && !ordered.includes(key)) {
      const index = previousSystemKey ? ordered.indexOf(previousSystemKey) : -1;
      ordered.splice(index + 1, 0, key);
    }
    if (has(key)) {
      previousSystemKey = key;
    }
  }

  for (const key of Object.keys(properties)) {
    if (isOrderable(key) && !ordered.includes(key)) {
      ordered.push(key);
    }
  }

  const all = has('title') ? ['title', ...ordered] : ordered;

  return {
    all,
    customKeys: all.filter((key) => !SYSTEM_FIELD_KEYS.has(key)),
  };
}
