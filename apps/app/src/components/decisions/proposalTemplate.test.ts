import type { XFormatPropertySchema } from '@op/common/client';
import { describe, expect, it } from 'vitest';

import {
  type ProposalTemplateSchema,
  BUDGET_FIELD_KEY,
  LOCATION_FIELD_KEY,
  addField,
  changeFieldType,
  ensureTitleField,
  getField,
  getEditableFields,
  getFieldIdForType,
  hasFieldErrors,
  promoteToBudget,
} from './proposalTemplate';

const template = (
  properties: ProposalTemplateSchema['properties'],
  required: string[] = [],
): ProposalTemplateSchema => ({
  type: 'object',
  properties,
  'x-field-order': Object.keys(properties ?? {}),
  required,
});

const title: XFormatPropertySchema = {
  type: 'string',
  title: 'Title',
  'x-format': 'short-text',
};
const goal: XFormatPropertySchema = {
  type: 'string',
  title: 'Goal',
  'x-format': 'short-text',
};
const choice = (options: string[]): XFormatPropertySchema => ({
  type: 'string',
  title: 'Area',
  'x-format': 'dropdown',
  oneOf: options.map((option) => ({ const: option, title: option })),
});

describe('getEditableFields', () => {
  it('leaves out the title, category and budget', () => {
    const fields = getEditableFields(
      template({
        title,
        category: { ...choice(['A', 'B']), title: 'Category' },
        budget: { type: 'number', title: 'Budget', 'x-format': 'money' },
        goal,
      }),
    );

    expect(fields.map((field) => field.id)).toEqual(['goal']);
  });
});

describe('hasFieldErrors', () => {
  it('passes a form whose fields are named and whose choice lists are filled', () => {
    expect(
      hasFieldErrors(template({ title, goal, area: choice(['A', 'B']) })),
    ).toBe(false);
  });

  it('fails a field with no name', () => {
    expect(
      hasFieldErrors(template({ title, goal: { ...goal, title: ' ' } })),
    ).toBe(true);
  });

  it.each([
    ['an empty choice', ['A', '']],
    ['a single choice', ['A']],
  ])('fails a choice list with %s', (_, options) => {
    expect(hasFieldErrors(template({ title, area: choice(options) }))).toBe(
      true,
    );
  });

  it('fails a category with no options, and passes one with a single option', () => {
    const category = (options: string[]): XFormatPropertySchema => ({
      ...choice(options),
      title: 'Category',
    });

    expect(hasFieldErrors(template({ title, category: category([]) }))).toBe(
      true,
    );
    expect(
      hasFieldErrors(template({ title, category: category(['Parks']) })),
    ).toBe(false);
    expect(hasFieldErrors(template({ title, area: choice(['Parks']) }))).toBe(
      true,
    );
  });

  it.each([[''], ['  ']])(
    'fails a category with an empty option %j',
    (value) => {
      expect(
        hasFieldErrors(
          template({
            title,
            category: { ...choice([value]), title: 'Category' },
          }),
        ),
      ).toBe(true);
    },
  );

  it('fails a category with two choices of the same name in any casing', () => {
    expect(
      hasFieldErrors(
        template({
          title,
          category: { ...choice(['Parks', ' parks']), title: 'Category' },
        }),
      ),
    ).toBe(true);
  });

  it('reads the options of a category that takes several answers', () => {
    const several: XFormatPropertySchema = {
      type: 'array',
      title: 'Category',
      'x-format': 'dropdown',
      items: { type: 'string', oneOf: [] },
    };

    expect(hasFieldErrors(template({ title, category: several }))).toBe(true);
  });

  it('ignores the fixed fields', () => {
    expect(hasFieldErrors(template({ title: { ...title, title: '' } }))).toBe(
      false,
    );
  });
});

describe('ensureTitleField', () => {
  it('adds a required title first to a form that has none', () => {
    const form = ensureTitleField(template({ goal }, ['goal']), 'Title');

    expect(form['x-field-order']).toEqual(['title', 'goal']);
    expect(form.required).toEqual(['title', 'goal']);
    expect(form.properties?.title).toMatchObject({
      title: 'Title',
      'x-format': 'short-text',
    });
  });

  it('lists the title as required once when the form required it without declaring it', () => {
    const form = ensureTitleField(
      { ...template({ goal }, ['title']), 'x-field-order': ['title', 'goal'] },
      'Title',
    );

    expect(form.required).toEqual(['title']);
    expect(form['x-field-order']).toEqual(['title', 'goal']);
  });

  it('makes an optional title required without moving or renaming it', () => {
    const form = ensureTitleField(
      template({ goal, title: { ...title, title: 'Name' } }),
      'Title',
    );

    expect(form['x-field-order']).toEqual(['goal', 'title']);
    expect(form.required).toEqual(['title']);
    expect(form.properties?.title?.title).toBe('Name');
  });

  it('returns a form that already has a required title unchanged', () => {
    const form = template({ title, goal }, ['title']);

    expect(ensureTitleField(form, 'Title')).toBe(form);
  });
});

describe('getFieldIdForType', () => {
  it('gives a location field the location key', () => {
    expect(getFieldIdForType('abc', 'location')).toBe(LOCATION_FIELD_KEY);
  });

  it('gives a field leaving the location type a fresh key', () => {
    const id = getFieldIdForType(LOCATION_FIELD_KEY, 'short_text');

    expect(id).not.toBe(LOCATION_FIELD_KEY);
    expect(id).toHaveLength(8);
  });

  it('gives the budget a fresh key when it stops being an amount', () => {
    expect(getFieldIdForType(BUDGET_FIELD_KEY, 'short_text')).not.toBe(
      BUDGET_FIELD_KEY,
    );
    expect(getFieldIdForType(BUDGET_FIELD_KEY, 'money')).toBe(BUDGET_FIELD_KEY);
  });

  it('keeps any other field’s key', () => {
    expect(getFieldIdForType('abc', 'dropdown')).toBe('abc');
  });
});

describe('promoteToBudget', () => {
  const amount: XFormatPropertySchema = {
    type: 'object',
    title: 'Amount',
    'x-format': 'money',
  };

  it('moves the budget key to the field and keeps the former budget as an amount', () => {
    const form = promoteToBudget(
      template({ title, budget: amount, match: { ...amount, title: 'Match' } }),
      'match',
      'old',
    );

    expect(form['x-field-order']).toEqual(['title', 'old', 'budget']);
    expect(form.properties?.budget?.title).toBe('Match');
    expect(form.properties?.old?.title).toBe('Amount');
  });

  it('keeps a required field required under the budget key', () => {
    const form = promoteToBudget(
      template({ title, match: amount }, ['match']),
      'match',
      'old',
    );

    expect(form.required).toEqual(['budget']);
  });

  it('promotes a field when the form has no budget yet', () => {
    const form = promoteToBudget(
      template({ title, match: amount }),
      'match',
      'old',
    );

    expect(form['x-field-order']).toEqual(['title', 'budget']);
  });
});

describe('money fields', () => {
  it('turns a text field into an amount asked in the default currency', () => {
    const form = changeFieldType(template({ title, goal }), 'goal', 'money');

    expect(form.properties?.goal).toEqual({
      type: 'object',
      title: 'Goal',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    });
  });

  it('reads an added amount as a currency field with its maximum', () => {
    const form = addField(template({ title }), 'funding', 'money', 'Funding');
    const withMax: ProposalTemplateSchema = {
      ...form,
      properties: {
        ...form.properties,
        funding: { ...form.properties?.funding, maximum: 500 },
      },
    };

    expect(getField(withMax, 'funding')).toMatchObject({
      fieldType: 'money',
      label: 'Funding',
      isCurrency: true,
      max: 500,
    });
  });
});
