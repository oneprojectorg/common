// @vitest-environment jsdom
import type { ProposalTemplateSchema } from '@op/common/client';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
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

const forms: ProposalTemplateSchema[] = [];

const emptyForm: ProposalTemplateSchema = { type: 'object', properties: {} };

// A new field scrolls itself into view, which jsdom has no layout for.
Element.prototype.scrollIntoView = () => {};

function Harness({
  initial,
  disabled = false,
}: {
  initial?: ProposalTemplateSchema;
  disabled?: boolean;
}) {
  const [form, setForm] = useState(initial ?? emptyForm);
  return (
    <PhaseFormEditor
      form={form}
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

/** Required lives in each card's Settings popover. */
const openSettings = (field: string, index = 0) =>
  fireEvent.click(
    screen
      .getAllByRole('button', { name: `Settings for ${field}` })
      .at(index) ?? document.body,
  );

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

afterEach(() => {
  cleanup();
  forms.length = 0;
});

describe('PhaseFormEditor', () => {
  it('always shows the title, locked and required, even on an empty form', () => {
    renderEditor();

    expect(screen.getByText('Title')).toBeTruthy();
    expect(screen.getByText('Title').closest('div')?.textContent).toContain(
      'Required',
    );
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

  it('adds a choice when Enter is pressed in the last filled one', () => {
    renderEditor();

    addField('Dropdown');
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

  it('reorders the fields and keeps the fixed ones first', () => {
    renderEditor({ initial: savedForm });

    fireEvent.click(screen.getByRole('button', { name: 'Reverse fields' }));

    expect(lastForm()?.['x-field-order']).toEqual([
      'title',
      'budget',
      'impact',
      'goal',
    ]);
  });

  it('leaves fixed fields other than the title out of the list', () => {
    renderEditor({ initial: savedForm });

    expect(screen.queryByText('Budget')).toBeNull();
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

  it('only lists the fields when it cannot be edited', () => {
    renderEditor({ initial: savedForm, disabled: true });

    expect(screen.getByText('Goal')).toBeTruthy();
    expect(screen.getByText('Impact')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add field' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reverse fields' })).toBeNull();
  });
});
