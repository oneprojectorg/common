import type {
  ProposalTemplateSchema,
  XFormatPropertySchema,
} from '@op/common/client';
import { describe, expect, it } from 'vitest';

import { validateAll } from './processBuilderValidation';

const goal = (maxLength: number): XFormatPropertySchema => ({
  type: 'string',
  title: 'Goal',
  'x-format': 'short-text',
  maxLength,
});
const budget = (maximum: number): XFormatPropertySchema => ({
  type: 'number',
  title: 'Budget',
  'x-format': 'money',
  maximum,
});
const proposalTemplate = (
  properties: ProposalTemplateSchema['properties'],
): ProposalTemplateSchema => ({
  type: 'object',
  properties,
  'x-field-order': Object.keys(properties ?? {}),
});

describe('validateAll', () => {
  it('passes a character limit of 0 and a budget maximum of 0, which the server accepts', () => {
    const summary = validateAll({
      proposalTemplate: proposalTemplate({ goal: goal(0), budget: budget(0) }),
    });
    const usual = validateAll({
      proposalTemplate: proposalTemplate({
        goal: goal(300),
        budget: budget(100),
      }),
    });

    expect(summary).toEqual(usual);
    expect(summary.sections.templateEditor).toBe(true);
    expect(
      summary.checklist.find((item) => item.id === 'proposalTemplateErrors')
        ?.isValid,
    ).toBe(true);
  });

  it.each([-5, 2.5])(
    'passes a character limit of %s, which only the phase admin refuses',
    (maxLength) => {
      const summary = validateAll({
        proposalTemplate: proposalTemplate({ goal: goal(maxLength) }),
      });

      expect(summary.sections.templateEditor).toBe(true);
    },
  );
});
