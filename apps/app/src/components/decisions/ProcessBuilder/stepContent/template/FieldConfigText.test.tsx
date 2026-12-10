// @vitest-environment jsdom
import type {
  ProposalTemplateSchema,
  XFormatPropertySchema,
} from '@op/common/client';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../../../lib/i18n/dictionaries/en.json';
import { getField } from '../../../proposalTemplate';
import { FieldConfigText } from './FieldConfigText';

const goal = (maxLength: number): XFormatPropertySchema => ({
  type: 'string',
  title: 'Goal',
  'x-format': 'short-text',
  maxLength,
});

const renderConfig = (
  saveTimeErrors?: Parameters<typeof FieldConfigText>[0]['saveTimeErrors'],
  schema = goal(-5),
) => {
  const template: ProposalTemplateSchema = {
    type: 'object',
    properties: { goal: schema },
    'x-field-order': ['goal'],
  };
  const field = getField(template, 'goal');
  if (!field) {
    throw new Error('The test template has no goal field');
  }
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <FieldConfigText
        field={field}
        fieldSchema={schema}
        saveTimeErrors={saveTimeErrors}
        onUpdateJsonSchema={() => {}}
      />
    </NextIntlClientProvider>,
  );
};

afterEach(cleanup);

describe('FieldConfigText', () => {
  it('says at once that a limit must be at least 1 in the process builder, as on dev', () => {
    renderConfig();

    expect(screen.getByRole('alert').textContent).toBe('Must be at least 1');
  });

  it('says nothing of a decimal limit in the process builder, as on dev', () => {
    renderConfig(undefined, goal(2.5));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says nothing of a whole-number limit in the process builder', () => {
    renderConfig(undefined, goal(200));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('waits for a save attempt in an editor that reveals errors then', () => {
    renderConfig({ shown: undefined });

    const limit = screen.getByRole('textbox', { name: 'Character limit' });
    expect(
      screen.queryByText('Enter a whole number of at least 1.'),
    ).toBeNull();
    expect(limit.getAttribute('aria-invalid')).toBeNull();
  });
});
