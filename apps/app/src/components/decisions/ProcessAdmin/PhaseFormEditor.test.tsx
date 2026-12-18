// @vitest-environment jsdom
import type { FormJsonSchema, XFormatPropertySchema } from '@op/common/client';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import type { CategorySettings } from '../proposalFormSchema';
import type { FieldDeleteBlock } from './AdminFieldCard';
import { PhaseFormEditor } from './PhaseFormEditor';

// dnd-kit measures layout, which jsdom has none of; a button stands in for a finished drag.
vi.mock('@op/sense/Sortable', () => ({
  Sortable: <Item extends { id: string }>({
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
      {items.map((item) => (
        <div key={item.id}>{children(item, { dragHandleProps: {} })}</div>
      ))}
    </div>
  ),
  DragHandle: () => null,
}));

const otherForm: FormJsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', title: 'Their title', 'x-format': 'short-text' },
    impact: { type: 'string', title: 'Impact', 'x-format': 'long-text' },
  },
  'x-field-order': ['title', 'impact'],
  required: ['title', 'impact'],
};

interface FormInput {
  processInstanceId: string;
  phaseId: string;
}

const api = vi.hoisted(() => {
  const state: {
    listError: Error | null;
    phases: { phaseId: string; name: string }[];
    formInputs: FormInput[];
  } = {
    listError: null,
    phases: [{ phaseId: 'intake', name: 'Intake' }],
    formInputs: [],
  };
  return state;
});

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      listDecisionProfiles: {
        useSuspenseQuery: () => {
          if (api.listError) {
            throw api.listError;
          }
          return [
            {
              items: [
                {
                  name: 'Spring grants',
                  processInstance: {
                    id: 'other',
                    access: { admin: true },
                    instanceData: {
                      phases: api.phases.map((phase) => ({
                        ...phase,
                        rules: { proposals: { submit: true } },
                      })),
                    },
                  },
                },
              ],
            },
          ];
        },
      },
    },
    useSuspenseQueries: (
      build: (queries: {
        decision: {
          getEffectiveProposalForm: (input: FormInput) => FormInput;
        };
      }) => FormInput[],
    ) => {
      const inputs = build({
        decision: { getEffectiveProposalForm: (input) => input },
      });
      api.formInputs = inputs;
      return [inputs.map(() => ({ formSchema: { schema: otherForm } }))];
    },
  },
}));

const forms: FormJsonSchema[] = [];

const emptyForm: FormJsonSchema = { type: 'object', properties: {} };

const titleOnlyForm: FormJsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
  },
  'x-field-order': ['title'],
  required: ['title'],
};

// A new field scrolls itself into view, which jsdom has no layout for.
Element.prototype.scrollIntoView = () => {};

const processCategories: CategorySettings = {
  labels: ['Parks', 'Housing'],
};

function Harness({
  initial,
  disabled = false,
  categorySettings = processCategories,
  budgetDeleteBlock,
}: {
  initial?: FormJsonSchema;
  budgetDeleteBlock?: FieldDeleteBlock;
  disabled?: boolean;
  categorySettings?: CategorySettings;
}) {
  const [form, setForm] = useState(initial ?? emptyForm);
  const [saveAttempt, setSaveAttempt] = useState(0);
  return (
    <>
      <PhaseFormEditor
        processInstanceId="current"
        form={form}
        noun="idea"
        budgetDeleteBlock={budgetDeleteBlock}
        categorySettings={categorySettings}
        disabled={disabled}
        saveAttempt={saveAttempt}
        onFormChange={(next) => {
          forms.push(next);
          setForm(next);
        }}
      />
      {disabled ? null : (
        <button type="button" onClick={() => setSaveAttempt((n) => n + 1)}>
          Try save
        </button>
      )}
    </>
  );
}

const renderEditor = (props: Parameters<typeof Harness>[0] = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Harness {...props} />
    </NextIntlClientProvider>,
  );

const lastForm = () => forms.at(-1);

const trySave = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Try save' }));

/** The text of the elements describing a control; fails on an id with no element. */
const describedText = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => {
      const description = document.getElementById(id);
      expect(description).toBeTruthy();
      return description?.textContent ?? '';
    })
    .join(' ');

/** Required and Confidential live in each card's Settings popover. */
const openSettings = (field: string, index = 0) =>
  fireEvent.click(
    screen
      .getAllByRole('button', { name: `Settings for ${field}` })
      .at(index) ?? document.body,
  );

const addField = (type: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
  fireEvent.click(screen.getByRole('menuitem', { name: type }));
};

const savedForm: FormJsonSchema = {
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

afterEach(() => {
  cleanup();
  forms.length = 0;
  api.listError = null;
  api.phases = [{ phaseId: 'intake', name: 'Intake' }];
});

describe('PhaseFormEditor', () => {
  it('shows the title first as a collapsed card, named for the process type, required and locked in place', () => {
    renderEditor();

    const title = screen.getByRole('button', { name: /^Idea name/ });
    expect(title.textContent).toContain('Required');
    expect(title.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('Always first')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shows a saved title name, and renames the title without moving it or making it optional', () => {
    renderEditor({ initial: titleOnlyForm });

    fireEvent.click(screen.getByRole('button', { name: /^Title/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: 'Project name' },
    });

    const form = lastForm();
    expect(form?.properties?.title).toMatchObject({ title: 'Project name' });
    expect(form?.['x-field-order']).toEqual(['title']);
    expect(form?.required).toEqual(['title']);
    expect(screen.getByRole('button', { name: /^Project name/ })).toBeTruthy();
  });

  it('keeps the first rename and description of a title the saved form lacks', () => {
    renderEditor();

    fireEvent.click(screen.getByRole('button', { name: /^Idea name/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: 'Project name' },
    });
    expect(lastForm()?.properties?.title).toMatchObject({
      title: 'Project name',
    });

    forms.length = 0;
    cleanup();
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: /^Idea name/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add description' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), {
      target: { value: 'A short, clear name' },
    });
    expect(lastForm()?.properties?.title).toMatchObject({
      description: 'A short, clear name',
    });
  });

  it('gives the title a description but no type change, settings or delete', () => {
    renderEditor({ initial: titleOnlyForm });

    fireEvent.click(screen.getByRole('button', { name: /^Title/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add description' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), {
      target: { value: 'A short, clear name' },
    });

    expect(lastForm()?.properties?.title).toMatchObject({
      description: 'A short, clear name',
    });
    expect(
      screen.getByRole('combobox', { name: 'Type' }).hasAttribute('disabled'),
    ).toBe(true);
    const typeHint = screen.getByRole('group', { name: 'Type' });
    expect(typeHint.tabIndex).toBe(0);
    expect(
      document.getElementById(typeHint.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('Every idea needs a name');
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /settings/i })).toBeNull();
  });

  it('flags a title with no name on save', () => {
    renderEditor({ initial: titleOnlyForm });

    fireEvent.click(screen.getByRole('button', { name: /^Title/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Try save' }));

    expect(screen.getByText('Field label is required')).toBeTruthy();
  });

  it('lists the saved title name when the form is read-only', () => {
    renderEditor({ initial: titleOnlyForm, disabled: true });

    expect(screen.getByText('Title')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('adds the questions of another process after its own, keeping its title', async () => {
    const user = userEvent.setup();
    renderEditor({ initial: titleOnlyForm });

    await user.click(
      screen.getByRole('button', {
        name: 'Questions from a previous process',
      }),
    );
    await user.click(
      await screen.findByRole('button', { name: /Spring grants/ }),
    );

    const form = lastForm();
    const [titleId, impactId] = form?.['x-field-order'] ?? [];
    expect(titleId).toBe('title');
    expect(form?.properties?.title?.title).toBe('Title');
    expect(impactId && form?.properties?.[impactId]).toMatchObject({
      title: 'Impact',
      'x-format': 'long-text',
    });
    expect(form?.required).toEqual(['title', impactId]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('asks for the form of each phase of another process that takes submissions', async () => {
    const user = userEvent.setup();
    renderEditor({ initial: titleOnlyForm });

    await user.click(
      screen.getByRole('button', { name: 'Questions from a previous process' }),
    );

    await screen.findByRole('button', { name: /Spring grants/ });
    expect(api.formInputs).toEqual([
      { processInstanceId: 'other', phaseId: 'intake' },
    ]);
  });

  it('says when no other process has questions to add', async () => {
    api.phases = [];
    const user = userEvent.setup();
    renderEditor({ initial: titleOnlyForm });

    await user.click(
      screen.getByRole('button', { name: 'Questions from a previous process' }),
    );

    expect((await screen.findByRole('status')).textContent).toBe(
      'None of the other processes you manage has questions to copy yet.',
    );
  });

  it('says when the other processes cannot be loaded', async () => {
    api.listError = new Error('down');
    const user = userEvent.setup();
    renderEditor({ initial: titleOnlyForm });

    await user.click(
      screen.getByRole('button', { name: 'Questions from a previous process' }),
    );

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        "Couldn't load your other processes. Try again later.",
      ),
    );
  });

  it('adds a text field that opens with its name in focus, and keeps the title in the form', () => {
    renderEditor();

    addField('Text');
    const name = screen.getByRole('textbox', { name: /Field name/ });
    fireEvent.change(name, { target: { value: 'Goal' } });

    const form = lastForm();
    const [id] = (form?.['x-field-order'] ?? []).slice(1);
    expect(form?.['x-field-order']?.[0]).toBe('title');
    expect(form?.required).toContain('title');
    expect(id && form?.properties?.[id]).toMatchObject({
      title: 'Goal',
      'x-format': 'long-text',
      maxLength: 3000,
    });
  });

  it('offers Text, Amount, Dropdown, Category and Location, in that order', () => {
    renderEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));

    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual(['Text', 'Amount', 'Multiple choice', 'Category', 'Location']);
  });

  it('names saved short and long text fields Text, and keeps their format and limit', async () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          goal: {
            type: 'string',
            title: 'Goal',
            'x-format': 'short-text',
            maxLength: 120,
          },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    expect(
      screen.getByRole('combobox', { name: 'Type' }).textContent,
    ).toContain('Text');
    expect(
      screen.getByRole('textbox', { name: 'Character limit' }),
    ).toHaveProperty('value', '120');
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Type' }));
    expect(await screen.findAllByRole('option', { name: 'Text' })).toHaveLength(
      1,
    );
    await user.keyboard('{Escape}');

    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: 'Main goal' },
    });
    expect(lastForm()?.properties?.goal).toMatchObject({
      title: 'Main goal',
      'x-format': 'short-text',
      maxLength: 120,
    });

    fireEvent.click(screen.getByRole('button', { name: /^Impact/ }));
    const types = screen.getAllByRole('combobox', { name: 'Type' });
    expect(types.at(-1)?.textContent).toContain('Text');
    expect(lastForm()?.properties?.impact?.['x-format']).toBe('long-text');
  });

  it('still lists a saved dropdown with its choices', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          ward: {
            type: 'string',
            title: 'Ward',
            'x-format': 'dropdown',
            oneOf: [
              { const: 'North', title: 'North' },
              { const: 'South', title: 'South' },
            ],
          },
        },
        'x-field-order': ['title', 'ward'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Ward/ }));

    expect(
      screen.getByRole('combobox', { name: 'Type' }).textContent,
    ).toContain('Multiple choice');
    expect(screen.getByRole('textbox', { name: 'Option 2' })).toHaveProperty(
      'value',
      'South',
    );
  });

  it('adds a multiple choice field with two choices to fill in', () => {
    renderEditor();

    addField('Multiple choice');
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

    addField('Multiple choice');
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

  it('adds a choice when Enter is pressed in the last filled one', () => {
    renderEditor();

    addField('Multiple choice');
    const id = lastForm()?.['x-field-order']?.[1] ?? '';
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Option 1' }), {
      key: 'Enter',
    });
    expect(lastForm()?.properties?.[id]?.oneOf).toHaveLength(2);

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Option 2' }), {
      key: 'Enter',
    });
    const third = screen.getByRole('textbox', { name: 'Option 3' });
    expect(document.activeElement).toBe(third);

    fireEvent.keyDown(third, { key: 'Enter' });
    expect(screen.queryByRole('textbox', { name: 'Option 4' })).toBeNull();
    expect(lastForm()?.properties?.[id]?.oneOf).toHaveLength(3);
  });

  it('returns focus to Add field after a field is deleted', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Goal' }));

    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add a field' }),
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

  it('keeps a description to one paragraph', async () => {
    const user = userEvent.setup();
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add description' }));
    const description = screen.getByRole('textbox', { name: 'Description' });

    await user.type(description, 'One{Enter}two');
    expect(lastForm()?.properties?.goal?.description).toBe('Onetwo');

    // Enter that confirms composed text (an IME) must reach the field.
    expect(
      fireEvent.keyDown(description, { key: 'Enter', isComposing: true }),
    ).toBe(true);

    fireEvent.change(description, { target: { value: 'a\nb\r\nc' } });
    expect(lastForm()?.properties?.goal?.description).toBe('a b c');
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

  it('lists the budget, says what it is for, and lists the category', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: { ...savedForm.properties, category: categoryField },
        'x-field-order': ['title', 'budget', 'goal', 'impact', 'category'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));

    expect(screen.getByText(/^Totals, sorting and voting costs/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Category/ })).toBeTruthy();
  });

  it('adds the budget from its own item, and says it is the budget', () => {
    renderEditor();

    addField('Amount');

    expect(lastForm()?.['x-field-order']).toEqual(['title', 'budget']);
    expect(lastForm()?.properties?.budget).toEqual({
      type: 'object',
      title: 'Amount',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    });
    expect(
      screen.getByText(
        'Totals, sorting and voting costs use this amount. A form has one Amount field.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    const budget = screen.getByRole('menuitem', { name: /^Amount/ });
    expect(budget.getAttribute('aria-disabled')).toBe('true');
    expect(budget.textContent).toContain('Only one can be added per form');
    expect(budget.textContent).not.toContain('Already in the form');
  });

  it('keeps Amount out of reach while a budget is saved outside the field order', () => {
    renderEditor({
      initial: { ...savedForm, 'x-field-order': ['title', 'goal'] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));

    expect(
      screen
        .getByRole('menuitem', { name: /^Amount/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('offers no type for the budget, and no amount type for other fields', async () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    expect(screen.queryAllByRole('combobox', { name: 'Type' })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Type' }));

    expect(await screen.findByRole('option', { name: 'Text' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Amount' })).toBeNull();
  });

  it('renames the budget and makes it required from its settings', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: 'Funding' },
    });
    openSettings('Funding');
    fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));

    expect(lastForm()?.properties?.budget?.title).toBe('Funding');
    expect(lastForm()?.required).toContain('budget');

    fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));
    expect(lastForm()?.required).not.toContain('budget');
  });

  it('removes the budget and offers it again', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));

    expect(lastForm()?.properties).not.toHaveProperty('budget');
    expect(lastForm()?.['x-field-order']).toEqual(['title', 'goal', 'impact']);
    addField('Amount');
    expect(lastForm()?.['x-field-order']).toEqual([
      'title',
      'goal',
      'impact',
      'budget',
    ]);
  });

  it('keeps the budget, and says why, while a voting phase spends from it', async () => {
    renderEditor({
      initial: savedForm,
      budgetDeleteBlock: {
        title: 'The Amount field is in use',
        description: 'Pick another voting method first.',
      },
    });
    const count = forms.length;

    fireEvent.click(screen.getByRole('button', { name: /^Budget/ }));
    const remove = screen.getByRole('button', { name: /^Delete/ });
    fireEvent.click(remove);

    const dialog = screen.getByRole('alertdialog', {
      name: 'The Amount field is in use',
    });
    expect(forms.length).toBe(count);
    expect(dialog.textContent).toContain('Pick another voting method first.');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(document.activeElement).toBe(remove));
    expect(forms.length).toBe(count);
  });

  it('adds a field without an error, even once focus leaves it', () => {
    renderEditor();

    addField('Text');
    const name = screen.getByRole('textbox', { name: /Field name/ });
    act(() => {
      name.blur();
    });

    expect(screen.queryByText('Field label is required')).toBeNull();
    expect(name.getAttribute('aria-invalid')).toBeNull();
  });

  it('says under its name that a field needs one once a save is tried', () => {
    renderEditor();

    addField('Text');
    trySave();

    const name = screen.getByRole('textbox', { name: /Field name/ });
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(name)).toContain('Field label is required');
  });

  it('still says what is wrong in the header of a card collapsed after a save attempt, and only once when open', () => {
    renderEditor();

    addField('Text');
    trySave();
    const header = screen.getByRole('button', { name: /^Untitled field/ });
    fireEvent.click(header);

    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(header.textContent).toContain('Field label is required');

    fireEvent.click(header);

    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(header.textContent).not.toContain('Field label is required');
    expect(screen.getAllByText('Field label is required')).toHaveLength(1);
  });

  it('clears a field’s error as soon as it is named', () => {
    renderEditor();

    addField('Text');
    trySave();
    const name = screen.getByRole('textbox', { name: /Field name/ });
    expect(screen.getByText('Field label is required')).toBeTruthy();
    fireEvent.change(name, { target: { value: 'Impact' } });

    expect(screen.queryByText('Field label is required')).toBeNull();
    expect(name.getAttribute('aria-invalid')).toBeNull();
  });

  it('keeps a field added after a save attempt clean until the next one', () => {
    renderEditor();

    addField('Text');
    trySave();
    addField('Text');
    expect(screen.getAllByText('Field label is required')).toHaveLength(1);

    trySave();
    expect(screen.getAllByText('Field label is required')).toHaveLength(2);
  });

  it('counts a field name’s characters once it is halfway to the limit', () => {
    renderEditor();

    addField('Text');
    const name = screen.getByRole('textbox', { name: /Field name/ });
    expect(name.getAttribute('maxlength')).toBe('120');

    fireEvent.change(name, { target: { value: 'a'.repeat(59) } });
    expect(screen.queryByText('59/120')).toBeNull();

    fireEvent.change(name, { target: { value: 'a'.repeat(60) } });
    expect(screen.getByText('60/120')).toBeTruthy();
    expect(name.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('shows the error of a field that arrived without a name only once a save is tried, and opens it', () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          goal: { type: 'string', title: '', 'x-format': 'short-text' },
        },
      },
    });

    expect(screen.queryByText('Field label is required')).toBeNull();
    trySave();

    expect(
      screen
        .getByRole('button', { name: /^Untitled field/ })
        .getAttribute('aria-expanded'),
    ).toBe('true');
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

  it('saves the budget’s currency and maximum', async () => {
    renderEditor();

    addField('Amount');
    const max = screen.getByRole('textbox', { name: 'Max amount' });
    fireEvent.change(max, { target: { value: '5000' } });
    fireEvent.blur(max);
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Currency' }));
    await user.click(await screen.findByRole('option', { name: /^Euro/ }));

    expect(lastForm()?.properties?.budget).toMatchObject({
      'x-format': 'money',
      maximum: 5000,
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'EUR' },
      },
    });
  });

  it('says under the box that a budget maximum must be at least 1, once a save is tried', () => {
    renderEditor();

    addField('Amount');
    const max = screen.getByRole('textbox', { name: 'Max amount' });
    fireEvent.change(max, { target: { value: '0.5' } });
    fireEvent.blur(max);
    expect(max.getAttribute('aria-invalid')).toBeNull();

    trySave();

    expect(max.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(max)).toContain(
      'Enter a maximum of at least 1, or leave it blank.',
    );
  });

  it('says under the box that a character limit must be a whole number of at least 1, once a save is tried', () => {
    renderEditor();

    addField('Text');
    const limit = screen.getByRole('textbox', { name: 'Character limit' });
    fireEvent.change(limit, { target: { value: '-5' } });
    fireEvent.blur(limit);
    expect(limit.getAttribute('aria-invalid')).toBeNull();

    trySave();

    expect(limit.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(limit)).toContain(
      'Enter a whole number of at least 1.',
    );

    fireEvent.change(limit, { target: { value: '200' } });
    expect(limit.getAttribute('aria-invalid')).toBeNull();
  });

  it('adds one location, required, at its fixed key', () => {
    renderEditor();

    addField('Location');

    expect(lastForm()?.['x-field-order']).toEqual(['title', 'location']);
    expect(lastForm()?.required).toContain('location');

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    expect(
      screen
        .getByRole('menuitem', { name: /^Location/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('moves a field retyped to location to its fixed key, required', async () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Type' }));
    await user.click(await screen.findByRole('option', { name: 'Location' }));

    expect(lastForm()?.['x-field-order']).toEqual([
      'title',
      'budget',
      'location',
      'impact',
    ]);
    expect(lastForm()?.properties).not.toHaveProperty('goal');
    expect(lastForm()?.required).toContain('location');
  });

  it('shows an inherited location as required, and says why other fields cannot become one', async () => {
    renderEditor({
      initial: {
        ...savedForm,
        properties: {
          ...savedForm.properties,
          location: { type: 'object', title: 'Where', 'x-format': 'location' },
        },
        'x-field-order': ['title', 'location', 'goal'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Where/ }));
    openSettings('Where');
    const required = screen.getByRole('switch', { name: /^Required/ });
    expect(required.getAttribute('aria-checked')).toBe('true');
    expect(required.hasAttribute('data-disabled')).toBe(true);

    fireEvent.keyDown(required, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: /^Where/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Type' }));
    expect(
      (await screen.findByRole('option', { name: /^Location/ })).getAttribute(
        'aria-disabled',
      ),
    ).toBe('true');
    expect(
      screen.getByRole('option', { name: /^Location/ }).textContent,
    ).toContain('Already in the form');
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
          budget: {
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
        'x-field-order': ['title', 'budget'],
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Funding/ }));
    const max = screen.getByRole('textbox', { name: 'Max amount' });
    fireEvent.change(max, { target: { value: '900' } });
    expect(lastForm()?.properties?.budget).toMatchObject({
      maximum: 900,
      properties: { currency: { default: 'EUR' } },
    });

    fireEvent.change(max, { target: { value: '' } });
    expect(lastForm()?.properties?.budget?.maximum).toBeUndefined();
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
      fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
      return screen.getByRole('menuitem', { name: /^Location/ });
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
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    const item = screen.getByRole('menuitem', { name: /^Category/ });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(item.textContent).toContain('Only one can be added per form');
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

  it('shows a new category as required and taking one answer in its settings', () => {
    renderEditor();

    addField('Category');
    openSettings('Category');

    expect(lastForm()?.properties?.category?.type).toEqual(['string', 'null']);
    expect(
      screen
        .getByRole('switch', { name: /^Required/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen
        .getByRole('switch', {
          name: 'Allow multiple categories to be selected',
        })
        .getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('switches a required category to several answers and back, keeping its options', () => {
    renderEditor();

    addField('Category');
    openSettings('Category');
    const multiple = screen.getByRole('switch', {
      name: 'Allow multiple categories to be selected',
    });
    fireEvent.click(multiple);

    expect(multiple.getAttribute('aria-checked')).toBe('true');
    expect(lastForm()?.required).toContain('category');
    expect(lastForm()?.properties?.category).toMatchObject({
      type: 'array',
      minItems: 1,
      items: {
        oneOf: [
          { const: 'Parks', title: 'Parks' },
          { const: 'Housing', title: 'Housing' },
        ],
      },
    });

    fireEvent.click(multiple);
    expect(lastForm()?.required).toContain('category');
    expect(lastForm()?.properties?.category).toMatchObject({
      type: ['string', 'null'],
      oneOf: [
        { const: 'Parks', title: 'Parks' },
        { const: 'Housing', title: 'Housing' },
        { const: null, title: '' },
      ],
    });
  });

  it('asks for at least one answer from a several-answer category only while it is required', () => {
    renderEditor();

    addField('Category');
    openSettings('Category');
    fireEvent.click(
      screen.getByRole('switch', {
        name: 'Allow multiple categories to be selected',
      }),
    );
    expect(lastForm()?.properties?.category).toHaveProperty('minItems', 1);

    const required = screen.getByRole('switch', { name: /^Required/ });
    fireEvent.click(required);
    expect(required.getAttribute('aria-checked')).toBe('false');
    expect(lastForm()?.required).not.toContain('category');
    expect(lastForm()?.properties?.category).not.toHaveProperty('minItems');
    expect(lastForm()?.properties?.category?.type).toBe('array');

    fireEvent.click(required);
    expect(lastForm()?.required).toContain('category');
    expect(lastForm()?.properties?.category).toHaveProperty('minItems', 1);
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
    trySave();
    expect(screen.queryByText('Field label is required')).toBeNull();
  });

  it('starts a category with one empty option when the process has none, and says so', () => {
    renderEditor({
      categorySettings: { ...processCategories, labels: [] },
    });

    addField('Category');
    fireEvent.blur(screen.getByRole('textbox', { name: 'Option 1' }));
    expect(screen.queryByText('Options cannot be empty')).toBeNull();
    trySave();

    const option = screen.getByRole('textbox', { name: 'Option 1' });
    expect(option.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(option)).toContain('Options cannot be empty');
    expect(
      screen.getByText('Options cannot be empty').closest('[aria-live]'),
    ).toBeTruthy();
  });

  it('marks the category choices that share a name once a save is tried', () => {
    renderEditor();

    addField('Category');
    fireEvent.click(screen.getByRole('button', { name: 'Add option' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Option 3' }), {
      target: { value: ' housing' },
    });
    trySave();

    const invalid = ['Option 1', 'Option 2', 'Option 3'].map((name) =>
      screen.getByRole('textbox', { name }).getAttribute('aria-invalid'),
    );
    expect(invalid).toEqual([null, 'true', 'true']);
    expect(
      describedText(screen.getByRole('textbox', { name: 'Option 1' })),
    ).toBe('Give each category a different name');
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
    trySave();

    expect(
      describedText(screen.getByRole('button', { name: 'Add option' })),
    ).toContain('Add at least one category');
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
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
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
    expect(screen.queryByRole('button', { name: 'Add a field' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reverse fields' })).toBeNull();
  });
});
