// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { compileProposalSchema } from '../forms/proposal';
import { ProposalFormRenderer } from './ProposalFormRenderer';

vi.mock('../../collaboration', () => ({}));
vi.mock('../location/LocationMapView', () => ({ LocationMapView: () => null }));

afterEach(cleanup);

describe('ProposalFormRenderer', () => {
  it('shows the fields in the order the form editor saved', () => {
    const fields = compileProposalSchema({
      type: 'object',
      properties: {
        title: { type: 'string', title: 'Proposal name' },
        budget: { type: 'object', title: 'Amount', 'x-format': 'money' },
        category: {
          type: 'string',
          title: 'Area',
          oneOf: [{ const: 'parks', title: 'Parks' }],
        },
        goal: { type: 'string', title: 'Goal', 'x-format': 'short-text' },
      },
      'x-field-order': ['title', 'goal', 'category', 'budget'],
    });

    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ProposalFormRenderer
          fields={fields}
          draft={{ title: '', category: [], budget: null, location: null }}
          decisionProfileId={null}
          onFieldChange={() => {}}
          mode="preview-version"
        />
      </NextIntlClientProvider>,
    );

    const text = container.textContent ?? '';
    const positions = ['Proposal name', 'Goal', 'Area', 'Amount'].map((label) =>
      text.indexOf(label),
    );

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});
