import { describe, expect, it } from 'vitest';

import { getProposalTemplateFieldOrder } from './getProposalTemplateFieldOrder';
import type { ProposalTemplateSchema } from './types';

const field = { type: 'string' } as const;
const money = { type: 'object', 'x-format': 'money' } as const;

function template(keys: string[], order?: string[]): ProposalTemplateSchema {
  return {
    type: 'object',
    properties: Object.fromEntries(
      keys.map((key) => [key, key === 'budget' ? money : field]),
    ),
    ...(order ? { 'x-field-order': order } : {}),
  };
}

describe('getProposalTemplateFieldOrder', () => {
  it('follows the saved order for the budget and category', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(
        ['title', 'budget', 'category', 'summary', 'goal'],
        ['title', 'summary', 'category', 'goal', 'budget'],
      ),
    );

    expect(all).toEqual(['title', 'summary', 'category', 'goal', 'budget']);
  });

  it('keeps the title first wherever the saved order puts it', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(['title', 'summary', 'budget'], ['summary', 'budget', 'title']),
    );

    expect(all).toEqual(['title', 'summary', 'budget']);
  });

  it('puts the title first when the saved order leaves it out', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(['title', 'summary'], ['summary']),
    );

    expect(all).toEqual(['title', 'summary']);
  });

  it('puts a category missing from the saved order after the budget', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(
        ['title', 'budget', 'summary', 'category'],
        ['title', 'budget', 'summary'],
      ),
    );

    expect(all).toEqual(['title', 'budget', 'category', 'summary']);
  });

  it('puts a budget missing from the saved order after the title', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(
        ['title', 'summary', 'category', 'budget'],
        ['title', 'summary', 'category'],
      ),
    );

    expect(all).toEqual(['title', 'budget', 'summary', 'category']);
  });

  it('puts a category missing from the saved order after the title when there is no budget', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(['title', 'summary', 'category'], ['title', 'summary']),
    );

    expect(all).toEqual(['title', 'category', 'summary']);
  });

  it('keeps a budget without the money format after the title', () => {
    const { all } = getProposalTemplateFieldOrder({
      type: 'object',
      properties: { title: field, summary: field, budget: { type: 'number' } },
      'x-field-order': ['title', 'summary', 'budget'],
    });

    expect(all).toEqual(['title', 'budget', 'summary']);
  });

  it('ignores saved keys that are not the template’s own properties', () => {
    const { all } = getProposalTemplateFieldOrder({
      type: 'object',
      properties: {},
      'x-field-order': ['constructor', 'toString'],
    });

    expect(all).toEqual([]);
  });

  it('leads with the title, budget and category when nothing is saved', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(['summary', 'category', 'budget', 'title']),
    );

    expect(all).toEqual(['title', 'budget', 'category', 'summary']);
  });

  it('appends fields missing from the saved order and skips stale keys', () => {
    const { all } = getProposalTemplateFieldOrder(
      template(['title', 'summary', 'goal'], ['title', 'gone', 'summary']),
    );

    expect(all).toEqual(['title', 'summary', 'goal']);
  });

  it('lists the custom fields apart, in the same order', () => {
    const { customKeys } = getProposalTemplateFieldOrder(
      template(
        ['title', 'budget', 'category', 'summary', 'goal'],
        ['title', 'goal', 'category', 'summary', 'budget'],
      ),
    );

    expect(customKeys).toEqual(['goal', 'summary']);
  });

  it('returns nothing for a template without properties', () => {
    expect(getProposalTemplateFieldOrder({ type: 'object' })).toEqual({
      all: [],
      customKeys: [],
    });
  });
});
