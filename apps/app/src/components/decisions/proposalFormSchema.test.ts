import {
  type XFormatPropertySchema,
  parseSchemaOptions,
} from '@op/common/client';
import { describe, expect, it } from 'vitest';

import {
  type FormJsonSchema,
  LOCATION_FIELD_KEY,
  addBudgetField,
  addCategoryField,
  appendFormQuestions,
  getQuestionsToAdd,
  setCategoryMultiple,
  setFieldRequired,
  ensureLockedFields,
  ensureTitleField,
  getEditableFields,
  getFieldIdForType,
  getFormFields,
  countFieldsWithErrors,
  getFieldErrors,
  reorderEditableFields,
  setBudgetCurrency,
  setBudgetMaximum,
} from './proposalFormSchema';

const template = (
  properties: FormJsonSchema['properties'],
  required: string[] = [],
): FormJsonSchema => ({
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

describe('getFormFields', () => {
  const category = { ...choice(['A', 'B']), title: 'Category' };
  const budget: XFormatPropertySchema = {
    type: 'number',
    title: 'Budget',
    'x-format': 'money',
  };

  it('lists the budget and category where the admin put them', () => {
    const form: FormJsonSchema = {
      ...template({ title, goal, category, budget }),
      'x-field-order': ['title', 'goal', 'category', 'budget'],
    };

    expect(getFormFields(form).map((field) => field.id)).toEqual([
      'goal',
      'category',
      'budget',
    ]);
  });

  it('lists a budget missing from the saved order first', () => {
    const form: FormJsonSchema = {
      ...template({ title, goal, budget }),
      'x-field-order': ['title', 'goal'],
    };

    expect(getFormFields(form).map((field) => field.id)).toEqual([
      'budget',
      'goal',
    ]);
  });

  it('lists a category missing from the saved order after the budget', () => {
    const form: FormJsonSchema = {
      ...template({ title, budget, goal, category }),
      'x-field-order': ['title', 'budget', 'goal'],
    };

    expect(getFormFields(form).map((field) => field.id)).toEqual([
      'budget',
      'category',
      'goal',
    ]);
  });
});

describe('ensureLockedFields', () => {
  const budget: XFormatPropertySchema = {
    type: 'object',
    title: 'Budget',
    'x-format': 'money',
  };
  const labels = { titleLabel: 'Title', categoryLabel: 'Category' };

  it('keeps the budget and category where the admin put them', () => {
    const form = ensureLockedFields(
      {
        ...template({
          title,
          goal,
          budget,
          category: { ...choice(['Parks']), title: 'Category' },
        }),
        'x-field-order': ['title', 'goal', 'category', 'budget'],
      },
      { ...labels, categories: [{ label: 'Parks' }] },
    );

    expect(form['x-field-order']).toEqual([
      'title',
      'goal',
      'category',
      'budget',
    ]);
  });

  it('puts a newly added category after the budget', () => {
    const form = ensureLockedFields(
      {
        ...template({ title, budget, goal }),
        'x-field-order': ['title', 'budget', 'goal'],
      },
      { ...labels, categories: [{ label: 'Parks' }] },
    );

    expect(form['x-field-order']).toEqual([
      'title',
      'budget',
      'category',
      'goal',
    ]);
  });
});

describe('reorderEditableFields', () => {
  const summary: XFormatPropertySchema = { ...goal, title: 'Summary' };

  it('keeps the budget and category in place when questions move', () => {
    const form = reorderEditableFields(
      {
        ...template({ title, goal, summary }),
        'x-field-order': ['title', 'goal', 'category', 'summary', 'budget'],
      },
      ['summary', 'goal'],
    );

    expect(form['x-field-order']).toEqual([
      'title',
      'summary',
      'category',
      'goal',
      'budget',
    ]);
  });

  it('places a question missing from the saved order where it was dragged', () => {
    const form = reorderEditableFields(
      {
        ...template({ title, goal, summary }),
        'x-field-order': ['title', 'goal'],
      },
      ['summary', 'goal'],
    );

    expect(form['x-field-order']).toEqual(['title', 'summary', 'goal']);
  });
});

describe('the budget maximum', () => {
  const budget: XFormatPropertySchema = {
    type: 'number',
    title: 'Budget',
    'x-format': 'money',
  };

  it.each([0, 0.5, -100])('fails a budget whose maximum is %s', (maximum) => {
    expect(
      countFieldsWithErrors(
        template({ title, budget: { ...budget, maximum } }),
      ),
    ).toBe(1);
  });

  it.each([1, 250.5])('passes a budget whose maximum is %s', (maximum) => {
    expect(
      countFieldsWithErrors(
        template({ title, budget: { ...budget, maximum } }),
      ),
    ).toBe(0);
  });

  it('passes a budget with no maximum', () => {
    expect(countFieldsWithErrors(template({ title, budget }))).toBe(0);
  });

  it('is left out of getFieldErrors, which the old builder reads', () => {
    const form = template({ title, budget: { ...budget, maximum: 0 } });

    expect(getFormFields(form).flatMap(getFieldErrors)).toEqual([]);
  });
});

describe('getFieldErrors', () => {
  it('leaves the character limit to the phase admin, as the old builder reads it', () => {
    const form = template({ title, goal: { ...goal, maxLength: 0 } });

    expect(getFormFields(form).flatMap(getFieldErrors)).toEqual([]);
    expect(countFieldsWithErrors(form)).toBe(1);
  });
});

describe('countFieldsWithErrors', () => {
  it.each([-5, 0, 2.5])(
    'fails a text field whose character limit is %s',
    (maxLength) => {
      expect(
        countFieldsWithErrors(
          template({ title, goal: { ...goal, maxLength } }),
        ),
      ).toBe(1);
    },
  );

  it('fails a long text field whose character limit is 0', () => {
    expect(
      countFieldsWithErrors(
        template({
          title,
          goal: { ...goal, 'x-format': 'long-text', maxLength: 0 },
        }),
      ),
    ).toBe(1);
  });

  it.each([1, 300])(
    'passes a text field whose character limit is %s',
    (maxLength) => {
      expect(
        countFieldsWithErrors(
          template({ title, goal: { ...goal, maxLength } }),
        ),
      ).toBe(0);
    },
  );

  it('passes a text field with no character limit, and a choice list carrying a stray one', () => {
    expect(
      countFieldsWithErrors(
        template({
          title,
          goal,
          area: { ...choice(['A', 'B']), maxLength: 0 },
        }),
      ),
    ).toBe(0);
  });

  it('passes a form whose fields are named and whose choice lists are filled', () => {
    expect(
      countFieldsWithErrors(
        template({ title, goal, area: choice(['A', 'B']) }),
      ),
    ).toBe(0);
  });

  it('fails a field with no name', () => {
    expect(
      countFieldsWithErrors(template({ title, goal: { ...goal, title: ' ' } })),
    ).toBe(1);
  });

  it.each([
    ['an empty choice', ['A', '']],
    ['a single choice', ['A']],
  ])('fails a choice list with %s', (_, options) => {
    expect(
      countFieldsWithErrors(template({ title, area: choice(options) })),
    ).toBe(1);
  });

  it('fails a category with no options, and passes one with a single option', () => {
    const category = (options: string[]): XFormatPropertySchema => ({
      ...choice(options),
      title: 'Category',
    });

    expect(
      countFieldsWithErrors(template({ title, category: category([]) })),
    ).toBe(1);
    expect(
      countFieldsWithErrors(template({ title, category: category(['Parks']) })),
    ).toBe(0);
    expect(
      countFieldsWithErrors(template({ title, area: choice(['Parks']) })),
    ).toBe(1);
  });

  it.each([[''], ['  ']])(
    'fails a category with an empty option %j',
    (value) => {
      expect(
        countFieldsWithErrors(
          template({
            title,
            category: { ...choice([value]), title: 'Category' },
          }),
        ),
      ).toBe(1);
    },
  );

  it('fails a category with two choices of the same name in any casing', () => {
    expect(
      countFieldsWithErrors(
        template({
          title,
          category: { ...choice(['Parks', ' parks']), title: 'Category' },
        }),
      ),
    ).toBe(1);
  });

  it('reads the options of a category that takes several answers', () => {
    const several: XFormatPropertySchema = {
      type: 'array',
      title: 'Category',
      'x-format': 'dropdown',
      items: { type: 'string', oneOf: [] },
    };

    expect(countFieldsWithErrors(template({ title, category: several }))).toBe(
      1,
    );
  });

  it('counts a title with no name, which the admin names in the form', () => {
    expect(
      countFieldsWithErrors(template({ title: { ...title, title: '' } })),
    ).toBe(1);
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

  it('keeps any other field’s key', () => {
    expect(getFieldIdForType('abc', 'dropdown')).toBe('abc');
  });
});

describe('the budget', () => {
  it('lists the budget in its place with its currency and maximum', () => {
    const form = setBudgetMaximum(
      setBudgetCurrency(
        addBudgetField(template({ title, goal }), 'Funding'),
        'EUR',
      ),
      500,
    );

    expect(getFormFields(form).map((field) => field.id)).toEqual([
      'goal',
      'budget',
    ]);
    expect(getFormFields(form)[1]).toMatchObject({
      fieldType: 'budget',
      label: 'Funding',
      currency: 'EUR',
      max: 500,
    });
  });

  it('keeps the currency when the maximum clears', () => {
    const form = setBudgetMaximum(
      setBudgetMaximum(
        setBudgetCurrency(addBudgetField(template({ title }), 'Budget'), 'GBP'),
        100,
      ),
      undefined,
    );

    expect(form.properties?.budget).toEqual({
      type: 'object',
      title: 'Budget',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'GBP' },
      },
    });
  });

  it('needs a name like any other field', () => {
    const form = addBudgetField(template({ title }), ' ');

    expect(countFieldsWithErrors(form)).toBe(1);
  });
});

describe('category options', () => {
  it.each([false, true])(
    'saves choices without the spaces around them (several answers: %s)',
    (allowMultiple) => {
      const form = setCategoryMultiple(
        addCategoryField(
          template({ title }),
          { labels: [' Parks ', 'Housing  '] },
          'Category',
        ),
        allowMultiple,
      );

      expect(
        parseSchemaOptions(form.properties?.category).map(
          (option) => option.value,
        ),
      ).toEqual(['Parks', 'Housing']);
    },
  );
});

describe('appendFormQuestions', () => {
  const location: XFormatPropertySchema = {
    type: 'object',
    title: 'Where',
    'x-format': 'location',
  };
  const ids =
    (...next: string[]) =>
    () =>
      next.shift() ?? 'extra';

  it("adds the questions after the form's own, under new ids, keeping the form's title", () => {
    const form = template({ title, goal }, ['title']);
    const source = template(
      {
        title: { ...title, title: 'Their title' },
        goal,
        area: choice(['A', 'B']),
      },
      ['title', 'goal'],
    );

    const result = appendFormQuestions(
      form,
      source,
      { labels: [] },
      ids('q1', 'q2'),
    );

    expect(result['x-field-order']).toEqual(['title', 'goal', 'q1', 'q2']);
    expect(result.properties?.title).toEqual(title);
    expect(result.properties?.q1).toEqual(goal);
    expect(result.properties?.q2).toEqual(choice(['A', 'B']));
    expect(result.required).toEqual(['title', 'q1']);
  });

  it('copies a budget, category and location only when the form has none', () => {
    const source = addCategoryField(
      addBudgetField(template({ title, location }), 'Amount'),
      { labels: ['Their category'] },
      'Theme',
    );

    const fresh = appendFormQuestions(
      template({ title }, ['title']),
      source,
      { labels: ['Ours'] },
      ids(),
    );
    expect(getFormFields(fresh).map((field) => field.id)).toEqual([
      LOCATION_FIELD_KEY,
      'budget',
      'category',
    ]);
    expect(
      getFormFields(fresh).find((field) => field.id === 'category')?.label,
    ).toBe('Theme');
    expect(
      parseSchemaOptions(fresh.properties?.category).map(
        (option) => option.value,
      ),
    ).toEqual(['Ours']);

    const full = appendFormQuestions(
      fresh,
      source,
      { labels: ['Ours'] },
      ids(),
    );
    expect(full).toEqual(fresh);
  });

  it('keeps whether a copied budget, category and location are required, and whether the category takes several answers', () => {
    const source = setFieldRequired(
      setCategoryMultiple(
        addCategoryField(
          addBudgetField(template({ title, location }), 'Amount'),
          { labels: ['Theirs'] },
          'Theme',
        ),
        true,
      ),
      'budget',
      true,
    );

    const result = appendFormQuestions(
      template({ title }, ['title']),
      source,
      { labels: ['Ours'] },
      ids(),
    );

    const required = Object.fromEntries(
      getFormFields(result).map((field) => [field.id, field.required]),
    );
    expect(required).toEqual({
      [LOCATION_FIELD_KEY]: false,
      budget: true,
      category: true,
    });
    expect(result.properties?.category?.type).toBe('array');
  });

  it('counts only the questions it would add', () => {
    const source = addBudgetField(
      template({ title, location, goal }),
      'Amount',
    );
    const form = addBudgetField(template({ title }, ['title']), 'Amount');

    expect(getQuestionsToAdd(form, source).map((field) => field.id)).toEqual([
      LOCATION_FIELD_KEY,
      'goal',
    ]);
    expect(
      getQuestionsToAdd(
        appendFormQuestions(form, source, { labels: [] }, ids('q1')),
        source,
      ).map((field) => field.id),
    ).toEqual(['goal']);
  });
});
