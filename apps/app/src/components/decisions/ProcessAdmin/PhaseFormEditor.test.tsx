// @vitest-environment jsdom
import type {
  ProposalTemplateSchema,
  XFormatPropertySchema,
} from '@op/common/client';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import type { CategorySettings } from '../proposalTemplate';
import { PhaseFormEditor } from './PhaseFormEditor';

// dnd-kit measures layout, which jsdom has none of; a button stands in for a finished drag.
vi.mock('@op/sense/Sortable', () => ({
  Sortable: <Item,>({
    items,
    onChange,
    children,
  }: {
    items: Item[];
    onChange: (items: Item[]) => void;
    children: (item: Item, controls: { dragHandleProps: object }) => ReactNode;
  }) => (
    <div>
      <button type="button" onClick={() => onChange([...items].reverse())}>
        Reverse fields
      </button>
      {items.map((item, index) => (
        <div key={index}>{children(item, { dragHandleProps: {} })}</div>
      ))}
    </div>
  ),
  DragHandle: () => null,
}));

const forms: ProposalTemplateSchema[] = [];

// A new field scrolls itself into view, which jsdom has no layout for.
Element.prototype.scrollIntoView = () => {};

const processCategories: CategorySettings = {
  labels: ['Parks', 'Housing'],
  allowMultiple: false,
  requireSelection: true,
};

function Harness({
  initial,
  disabled = false,
  categorySettings = processCategories,
}: {
  initial?: ProposalTemplateSchema;
  disabled?: boolean;
  categorySettings?: CategorySettings;
}) {
  const [form, setForm] = useState(initial);
  return (
    <PhaseFormEditor
      form={form}
      categorySettings={categorySettings}
      disabled={disabled}
      onFormChange={(next) => {
        forms.push(next);
        setForm(next);
      }}
    />
  );
}

const renderEditor = (props: Parameters<typeof Harness>[0] = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Harness {...props} />
    </NextIntlClientProvider>,
  );

const lastForm = () => forms.at(-1);

/** Required and Confidential live in each card's Settings popover. */
const openSettings = (field: string, index = 0) =>
  fireEvent.click(
    screen
      .getAllByRole('button', { name: `Settings for ${field}` })
      .at(index) ?? document.body,
  );

const budgetSwitches = () =>
  screen.getAllByRole('switch', { name: /^Use as the proposal budget/ });
const budgetSwitch = () =>
  screen.getByRole('switch', { name: /^Use as the proposal budget/ });
const budgetSwitchOf = (field: string) =>
  screen.getByRole('switch', {
    name: `Use as the proposal budget: \u2068${field}\u2069`,
  });
const description = (element: HTMLElement) =>
  document.getElementById(element.getAttribute('aria-describedby') ?? '')
    ?.textContent;

const addField = (type: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
  fireEvent.click(screen.getByRole('menuitem', { name: type }));
};

const savedForm: ProposalTemplateSchema = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      title: 'Proposal title',
      'x-format': 'short-text',
    },
    budget: { type: 'number', title: 'Budget', 'x-format': 'money' },
    goal: { type: 'string', title: 'Goal', 'x-format': 'short-text' },
    impact: { type: 'string', title: 'Impact', 'x-format': 'long-text' },
  },
  'x-field-order': ['title', 'budget', 'goal', 'impact'],
  required: ['title', 'goal'],
};

const categoryField: XFormatPropertySchema = {
  type: ['string', 'null'],
  title: 'Category',
  'x-format': 'dropdown',
  oneOf: [{ const: 'Parks', title: 'Parks' }],
};

const twoAmounts: ProposalTemplateSchema = {
  type: 'object',
  properties: {
    title: savedForm.properties?.title ?? {},
    budget: { type: 'object', title: 'Budget', 'x-format': 'money' },
    match: { type: 'object', title: 'Matching funds', 'x-format': 'money' },
  },
  'x-field-order': ['title', 'budget', 'match'],
  required: ['title'],
};

afterEach(() => {
  cleanup();
  forms.length = 0;
});

describe('PhaseFormEditor', () => {
  it('always shows the title, locked and required, even on an empty form', () => {
    renderEditor();

    expect(screen.getByText('Proposal title')).toBeTruthy();
    expect(
      screen.getByText('Proposal title').closest('div')?.textContent,
    ).toContain('Required');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('adds a text field that opens with its name in focus, and keeps the title in the form', () => {
    renderEditor();

    addField('Short text');
    const name = screen.getByRole('textbox', { name: /Field name/ });
    fireEvent.change(name, { target: { value: 'Goal' } });

    const form = lastForm();
    const [id] = (form?.['x-field-order'] ?? []).slice(1);
    expect(form?.['x-field-order']?.[0]).toBe('title');
    expect(form?.required).toContain('title');
    expect(id && form?.properties?.[id]).toMatchObject({
      title: 'Goal',
      'x-format': 'short-text',
    });
  });

  it('adds a multiple choice field with two choices to fill in', () => {
    renderEditor();

    addField('Dropdown');
    fireEvent.change(screen.getByRole('textbox', { name: 'Option 1' }), {
      target: { value: 'Riverside' },
    });

    const form = lastForm();
    const id = form?.['x-field-order']?.[1] ?? '';
    expect(form?.properties?.[id]?.oneOf).toEqual([
      { const: 'Riverside', title: 'Riverside' },
      { const: 'Option 2', title: 'Option 2' },
    ]);
  });

  it('keeps a dropdown at two choices, and moves focus as choices come and go', () => {
    renderEditor();

    addField('Dropdown');
    const id = lastForm()?.['x-field-order']?.[1] ?? '';
    const removeFirst = screen.getByRole('button', { name: 'Remove option 1' });
    fireEvent.click(removeFirst);
    expect(lastForm()?.properties?.[id]?.oneOf).toHaveLength(2);
    expect(removeFirst.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Add option' }));
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Option 3' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove option 2' }));
    expect(lastForm()?.properties?.[id]?.oneOf).toHaveLength(2);
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Option 2' }),
    );
  });

  it('returns focus to Add field after a field is deleted', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Goal' }));

    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add field' }),
    );
  });

  it('reveals a description input in focus, and shows one a field already has', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add description' }));
    const description = screen.getByRole('textbox', { name: 'Description' });
    expect(document.activeElement).toBe(description);

    fireEvent.change(description, { target: { value: 'What changes' } });
    expect(lastForm()?.properties?.goal?.description).toBe('What changes');
    expect(screen.getByText('12/250')).toBeTruthy();
  });

  it('makes a field required and optional again', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Impact/ }));
    openSettings('Impact');
    const required = screen.getByRole('switch', { name: /^Required/ });
    fireEvent.click(required);
    expect(lastForm()?.required).toContain('impact');

    fireEvent.click(required);
    expect(lastForm()?.required).not.toContain('impact');
  });

  it('removes a field', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));

    expect(lastForm()?.properties).not.toHaveProperty('goal');
    expect(lastForm()?.['x-field-order']).toEqual([
      'title',
      'budget',
      'impact',
    ]);
    expect(screen.queryByText('Goal')).toBeNull();
  });

  it('reorders the fields and keeps the unlisted ones first', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: { ...savedForm.properties, category: categoryField },
        'x-field-order': ['title', 'category', 'budget', 'goal', 'impact'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reverse fields' }));

    expect(lastForm()?.['x-field-order']).toEqual([
      'title',
      'impact',
      'goal',
      'budget',
      'category',
    ]);
  });

  it('lists the budget and the category', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: { ...savedForm.properties, category: categoryField },
        'x-field-order': ['title', 'budget', 'goal', 'impact', 'category'],
      },
    });

    expect(screen.getByRole('button', { name: /^Budget/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Category/ })).toBeTruthy();
  });

  it('makes the first amount added the budget, and later ones plain amounts', () => {
    renderEditor();

    addField('Amount');
    addField('Amount');

    const order = lastForm()?.['x-field-order'] ?? [];
    expect(order[1]).toBe('budget');
    expect(order[2]).not.toBe('budget');
    expect(
      budgetSwitches().map((element) => element.getAttribute('aria-checked')),
    ).toEqual(['true', 'false']);
  });

  it('moves the budget to another amount and says so', () => {
    renderEditor({ initial: twoAmounts });

    fireEvent.click(screen.getByRole('button', { name: /^Matching funds/ }));
    expect(description(budgetSwitch())).toBe(
      'Totals, sorting and voting costs use this amount. A form has one budget field. \u2068Budget\u2069 is the budget field now. Turning this on moves the budget to this field.',
    );
    fireEvent.click(budgetSwitch());

    const form = lastForm();
    expect(form?.properties?.budget?.title).toBe('Matching funds');
    const former = Object.entries(form?.properties ?? {}).find(
      ([, schema]) => typeof schema === 'object' && schema.title === 'Budget',
    );
    expect(former).toBeDefined();
    expect(former?.[0]).not.toBe('budget');
    expect(form?.['x-field-order']).toEqual(['title', former?.[0], 'budget']);
    expect(form?.required).toEqual(['title']);
    expect(form?.properties).not.toHaveProperty('match');
    expect(
      screen
        .getByText('Matching funds is now the budget, replacing Budget')
        .closest('[aria-live="polite"]'),
    ).toBeTruthy();
    expect(document.activeElement).toBe(budgetSwitchOf('Matching funds'));

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    expect(budgetSwitchOf('Budget').getAttribute('aria-checked')).toBe('false');
    expect(budgetSwitchOf('Matching funds').getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('keeps the budget switch out of Settings and says nothing of another budget when there is none', () => {
    renderEditor();

    addField('Amount');
    addField('Amount');
    fireEvent.click(budgetSwitches()[0] ?? document.body);

    expect(description(budgetSwitches()[1] ?? document.body)).toBe(
      'Totals, sorting and voting costs use this amount. A form has one budget field.',
    );
    openSettings('Untitled field', 1);
    const popup = screen.getByRole('dialog', {
      name: 'Settings for Untitled field',
    });
    expect(
      within(popup).queryByRole('switch', { name: /proposal budget/ }),
    ).toBeNull();
    expect(
      within(popup).getByRole('switch', { name: /^Required/ }),
    ).toBeTruthy();
  });

  it('leaves the form without a budget when the budget is turned off', () => {
    renderEditor({ initial: twoAmounts });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    expect(description(budgetSwitch())).toBe(
      'Totals, sorting and voting costs use this amount. A form has one budget field.',
    );
    fireEvent.click(budgetSwitch());

    expect(lastForm()?.properties).not.toHaveProperty('budget');
    expect(lastForm()?.properties).toHaveProperty('match');
    expect(screen.getByText('Budget is no longer the budget')).toBeTruthy();
    expect(document.activeElement).toBe(budgetSwitch());
  });

  it('keeps focus on the switch when a just-added budget is turned off and on', () => {
    renderEditor();

    addField('Amount');
    fireEvent.click(budgetSwitch());
    fireEvent.click(budgetSwitch());

    expect(lastForm()?.['x-field-order']).toEqual(['title', 'budget']);
    expect(document.activeElement).toBe(budgetSwitch());
  });

  it('makes an amount the budget once the budget is gone, and says so', () => {
    renderEditor({ initial: twoAmounts });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Matching funds/ }));
    fireEvent.click(budgetSwitch());

    expect(lastForm()?.properties?.budget?.title).toBe('Matching funds');
    expect(screen.getByText('Matching funds is now the budget')).toBeTruthy();
  });

  it('makes the next amount added the budget once the budget is gone', () => {
    renderEditor({ initial: twoAmounts });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));
    addField('Amount');

    expect(lastForm()?.['x-field-order']).toEqual(['title', 'match', 'budget']);
  });

  it('promotes nothing when the budget is removed', () => {
    renderEditor({ initial: twoAmounts });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));

    expect(lastForm()?.properties).not.toHaveProperty('budget');
    expect(lastForm()?.properties).toHaveProperty('match');
  });

  it('says a field needs a name once focus leaves it empty', () => {
    renderEditor();

    addField('Long text');
    const name = screen.getByRole('textbox', { name: /Field name/ });
    act(() => {
      name.blur();
    });

    expect(screen.getByText('Field label is required')).toBeTruthy();
  });

  it('clears a field’s error as soon as it is named', () => {
    renderEditor();

    addField('Long text');
    const name = screen.getByRole('textbox', { name: /Field name/ });
    act(() => {
      name.blur();
    });
    expect(screen.getByText('Field label is required')).toBeTruthy();
    fireEvent.change(name, { target: { value: 'Impact' } });

    expect(screen.queryByText('Field label is required')).toBeNull();
  });

  it('shows the error of a field that arrived without a name', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          goal: { type: 'string', title: '', 'x-format': 'short-text' },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Untitled field/ }));

    expect(screen.getByText('Field label is required')).toBeTruthy();
  });

  it('puts a required title first when it edits a form that had none', () => {
    renderEditor({
      initial: {
        type: 'object',
        properties: { goal: savedForm.properties?.goal ?? {} },
        'x-field-order': ['goal'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    openSettings('Goal');
    fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));

    expect(lastForm()?.['x-field-order']).toEqual(['title', 'goal']);
    expect(lastForm()?.required).toEqual(['title', 'goal']);
  });

  it('names the type of an inherited location field it does not offer', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          location: { type: 'object', title: 'Where', 'x-format': 'location' },
        },
        'x-field-order': ['title', 'location'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Where/ }));

    expect(
      screen.getByRole('combobox', { name: 'Type' }).textContent,
    ).toContain('Location');
  });

  it('adds an amount asked in the default currency, with a maximum', () => {
    renderEditor();

    addField('Amount');
    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: 'Funding' },
    });
    const max = screen.getByRole('textbox', { name: 'Max amount' });
    fireEvent.change(max, { target: { value: '5000' } });
    fireEvent.blur(max);

    const form = lastForm();
    const id = form?.['x-field-order']?.[1] ?? '';
    expect(form?.properties?.[id]).toMatchObject({
      title: 'Funding',
      'x-format': 'money',
      maximum: 5000,
      properties: { currency: { default: 'USD' } },
    });
  });

  it('adds one location, required, at its fixed key', () => {
    renderEditor();

    addField('Location');

    expect(lastForm()?.['x-field-order']).toEqual(['title', 'location']);
    expect(lastForm()?.required).toContain('location');

    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    expect(
      screen
        .getByRole('menuitem', { name: 'Location' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('shows the confidential setting as coming soon, so it promises nothing', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    openSettings('Goal');
    const confidential = screen.getByRole('switch', { name: /^Confidential/ });

    expect(confidential.hasAttribute('data-disabled')).toBe(true);
    expect(
      document.getElementById(
        confidential.getAttribute('aria-describedby') ?? '',
      )?.textContent,
    ).toMatch(/^Coming soon/);
  });

  it('keeps a saved currency when the maximum changes or clears', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          funding: {
            type: 'object',
            title: 'Funding',
            'x-format': 'money',
            maximum: 100,
            properties: {
              amount: { type: 'number' },
              currency: { type: 'string', default: 'EUR' },
            },
          },
        },
        'x-field-order': ['title', 'funding'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Funding/ }));
    const max = screen.getByRole('textbox', { name: 'Max amount' });
    fireEvent.change(max, { target: { value: '900' } });
    expect(lastForm()?.properties?.funding).toMatchObject({
      maximum: 900,
      properties: { currency: { default: 'EUR' } },
    });

    fireEvent.change(max, { target: { value: '' } });
    expect(lastForm()?.properties?.funding?.maximum).toBeUndefined();
    expect(screen.getByText('€')).toBeTruthy();
  });

  it('offers a location again once the saved one is removed', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          location: { type: 'object', title: 'Where', 'x-format': 'location' },
        },
        'x-field-order': ['title', 'location'],
        required: ['title', 'location'],
      },
    });
    const locationItem = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
      return screen.getByRole('menuitem', { name: 'Location' });
    };

    expect(locationItem().getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });

    fireEvent.click(screen.getByRole('button', { name: /^Where/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));

    expect(locationItem().getAttribute('aria-disabled')).toBeNull();
  });

  it('adds a required category with the process categories, once', () => {
    renderEditor();

    addField('Category');

    const form = lastForm();
    expect(form?.properties?.category).toMatchObject({
      title: 'Category',
      'x-format': 'dropdown',
      oneOf: [
        { const: 'Parks', title: 'Parks' },
        { const: 'Housing', title: 'Housing' },
        { const: null, title: '' },
      ],
    });
    expect(form?.required).toContain('category');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    const item = screen.getByRole('menuitem', { name: /^Category/ });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(item.textContent).toContain('Already in the form');
  });

  it('renames, adds and removes category options', () => {
    renderEditor();

    addField('Category');
    fireEvent.change(screen.getByRole('textbox', { name: 'Option 1' }), {
      target: { value: 'Parks and trails' },
    });
    const [, removeHousing] = screen.getAllByRole('button', {
      name: /^Remove option/,
    });
    expect(removeHousing).toBeDefined();
    if (removeHousing) {
      fireEvent.click(removeHousing);
    }

    expect(lastForm()?.properties?.category?.oneOf).toEqual([
      { const: 'Parks and trails', title: 'Parks and trails' },
      { const: null, title: '' },
    ]);
  });

  it('keeps several categories selectable when the process allows it', () => {
    renderEditor({
      categorySettings: { ...processCategories, allowMultiple: true },
    });

    addField('Category');
    fireEvent.change(screen.getByRole('textbox', { name: 'Option 2' }), {
      target: { value: 'Homes' },
    });

    expect(lastForm()?.properties?.category).toMatchObject({
      type: 'array',
      minItems: 1,
      items: {
        oneOf: [
          { const: 'Parks', title: 'Parks' },
          { const: 'Homes', title: 'Homes' },
        ],
      },
    });
  });

  it('keeps a saved category taking several answers when its options change', () => {
    renderEditor({
      initial: {
        type: 'object',
        properties: {
          category: {
            type: 'array',
            title: '',
            'x-format': 'dropdown',
            items: {
              type: 'string',
              oneOf: [{ const: 'Parks', title: 'Parks' }],
            },
          },
        },
        'x-field-order': ['category'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Category/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Option 1' }), {
      target: { value: 'Trails' },
    });

    expect(lastForm()?.properties?.category?.type).toBe('array');
    expect(screen.queryByText('Field label is required')).toBeNull();
  });

  it('starts a category with one empty option when the process has none, and says so', () => {
    renderEditor({
      categorySettings: { ...processCategories, labels: [] },
    });

    addField('Category');
    fireEvent.blur(screen.getByRole('textbox', { name: 'Option 1' }));

    expect(
      screen.getByText('Options cannot be empty').closest('[aria-live]'),
    ).toBeTruthy();
  });

  it('adds an optional category when the process does not require one', () => {
    renderEditor({
      categorySettings: { ...processCategories, requireSelection: false },
    });

    addField('Category');

    expect(lastForm()?.required).not.toContain('category');
  });

  it('focuses the first option of a category it adds', () => {
    renderEditor();

    addField('Category');

    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Option 1' }),
    );
  });

  it('says a category needs a choice once every option is removed', () => {
    renderEditor({
      categorySettings: { ...processCategories, labels: ['Parks'] },
    });

    addField('Category');
    fireEvent.click(screen.getByRole('button', { name: /^Remove option/ }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add option' }),
    );
    fireEvent.blur(screen.getByRole('button', { name: 'Add option' }));

    expect(screen.getByText('Add at least one category')).toBeTruthy();
  });

  it('offers no second category on a form that has one', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          category: {
            type: ['string', 'null'],
            title: 'Category',
            'x-format': 'dropdown',
            oneOf: [{ const: 'Parks', title: 'Parks' }],
          },
        },
        'x-field-order': [...(savedForm['x-field-order'] ?? []), 'category'],
      },
    });

    expect(screen.getByRole('button', { name: /^Category/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    expect(
      screen
        .getByRole('menuitem', { name: /^Category/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('removes the category and offers it again', () => {
    renderEditor();

    addField('Category');
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));

    expect(lastForm()?.properties).not.toHaveProperty('category');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    expect(
      screen
        .getByRole('menuitem', { name: /^Category/ })
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
  });

  it('only lists the fields when it cannot be edited', () => {
    renderEditor({ initial: savedForm, disabled: true });

    expect(screen.getByText('Goal')).toBeTruthy();
    expect(screen.getByText('Impact')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add field' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reverse fields' })).toBeNull();
  });
});
