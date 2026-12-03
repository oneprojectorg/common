// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import en from '../../lib/i18n/dictionaries/en.json';
import { CollaborativeBudgetField } from './CollaborativeBudgetField';

const ydoc = new Y.Doc();

vi.mock('./CollaborativeDocContext', () => ({
  useCollaborativeDoc: () => ({ ydoc }),
}));

function writeFragment(name: string, text: string) {
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText(text)]);
  ydoc.getXmlFragment(name).insert(0, [paragraph]);
}

afterEach(cleanup);

describe('CollaborativeBudgetField', () => {
  it('reads each amount from its own fragment, not the budget', () => {
    writeFragment('budget', JSON.stringify({ amount: 100, currency: 'USD' }));
    writeFragment(
      'field_abc',
      JSON.stringify({ amount: 250, currency: 'USD' }),
    );

    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <CollaborativeBudgetField title="Budget" fragmentName="budget" />
        <CollaborativeBudgetField
          title="Matching funds"
          fragmentName="field_abc"
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole('textbox', { name: /^Budget/ })).toHaveProperty(
      'value',
      '100',
    );
    expect(
      screen.getByRole('textbox', { name: /^Matching funds/ }),
    ).toHaveProperty('value', '250');
  });
});
