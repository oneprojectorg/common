// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import messages from '../../lib/i18n/dictionaries/en.json';
import { CollaborativeBudgetField } from './CollaborativeBudgetField';

let ydoc = new Y.Doc();

vi.mock('./CollaborativeDocContext', () => ({
  useCollaborativeDoc: () => ({ ydoc }),
}));

afterEach(() => {
  cleanup();
  ydoc = new Y.Doc();
});

const seedFragment = (text: string) => {
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText(text)]);
  ydoc.getXmlFragment('budget').insert(0, [paragraph]);
};

const readFragment = () => {
  const paragraph = ydoc.getXmlFragment('budget').get(0);
  return paragraph instanceof Y.XmlElement ? paragraph.toString() : '';
};

const renderField = (
  props: Partial<Parameters<typeof CollaborativeBudgetField>[0]> = {},
) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CollaborativeBudgetField title="Budget" {...props} />
    </NextIntlClientProvider>,
  );

describe('CollaborativeBudgetField', () => {
  it('shows the euro sign and saves euros when the template is in euros', () => {
    const onChange = vi.fn();
    renderField({ currency: 'EUR', onChange });

    expect(screen.getByText('€')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Budget'), {
      target: { value: '1000' },
    });

    expect(onChange).toHaveBeenLastCalledWith({
      currency: 'EUR',
      amount: 1000,
    });
    expect(readFragment()).toContain('{"currency":"EUR","amount":1000}');
  });

  it('shows the template currency over a saved dollar answer and writes nothing on open', () => {
    seedFragment('{"currency":"USD","amount":500}');
    const updates = vi.fn();
    ydoc.on('update', updates);

    renderField({ currency: 'EUR' });

    expect(screen.getByText('€')).toBeTruthy();
    expect(screen.getByLabelText('Budget')).toHaveProperty('value', '500');
    expect(updates).not.toHaveBeenCalled();
  });

  it('saves an edited dollar answer in the template currency', () => {
    seedFragment('{"currency":"USD","amount":500}');
    const onChange = vi.fn();
    renderField({ currency: 'EUR', onChange });

    fireEvent.change(screen.getByLabelText('Budget'), {
      target: { value: '750' },
    });

    expect(onChange).toHaveBeenLastCalledWith({
      currency: 'EUR',
      amount: 750,
    });
  });

  it('shows the dollar sign when no currency is given', () => {
    renderField();

    expect(screen.getByText('$')).toBeTruthy();
  });
});
