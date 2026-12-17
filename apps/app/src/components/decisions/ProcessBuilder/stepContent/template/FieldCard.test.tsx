// @vitest-environment jsdom
import type { FormJsonSchema, XFormatPropertySchema } from '@op/common/client';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../../../lib/i18n/dictionaries/en.json';
import { getField } from '../../../proposalFormSchema';
import { FieldCard } from './FieldCard';

const goal: XFormatPropertySchema = {
  type: 'string',
  title: 'Goal',
  description: 'What changes',
  'x-format': 'short-text',
};

const renderCard = () => {
  const template: FormJsonSchema = {
    type: 'object',
    properties: { goal },
    'x-field-order': ['goal'],
  };
  const field = getField(template, 'goal');
  if (!field) {
    throw new Error('The test template has no goal field');
  }
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <FieldCard
        field={field}
        fieldSchema={goal}
        isExpanded
        controls={{
          dragHandleProps: {
            ref: () => {},
            tabIndex: 0,
            role: 'button',
            'aria-roledescription': 'sortable',
            'aria-describedby': '',
            'aria-disabled': false,
            'aria-pressed': undefined,
          },
          isDragging: false,
          isDropTarget: false,
          index: 0,
        }}
      />
    </NextIntlClientProvider>,
  );
};

afterEach(cleanup);

describe('FieldCard', () => {
  it('caps a field description at 500 characters', () => {
    renderCard();

    const description = screen.getByRole('textbox', { name: 'Description' });
    expect(description.getAttribute('maxLength')).toBe('500');
    expect(screen.getByText('12/500')).toBeTruthy();
  });
});
