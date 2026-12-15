import { describe, expect, it } from 'vitest';

import {
  formatResultAmount,
  renderResultNotificationMessage,
  resolveResultAmount,
  selectResultNotificationTemplate,
} from './resultNotificationTemplate';

const values = {
  name: 'Ada',
  proposal: 'Community Garden Revamp',
  amount: '$12,000',
};

describe('renderResultNotificationMessage', () => {
  it('substitutes every supported token', () => {
    expect(
      renderResultNotificationMessage({
        template:
          'Hi {{name}},\n\n"{{proposal}}" was awarded {{amount}}.\n\nThanks.',
        values,
      }),
    ).toBe(
      'Hi Ada,\n\n"Community Garden Revamp" was awarded $12,000.\n\nThanks.',
    );
  });

  it('does not re-expand a token that appears inside a substituted value', () => {
    expect(
      renderResultNotificationMessage({
        template: 'Hi {{name}}, about {{proposal}}.',
        values: { ...values, proposal: '{{name}} is not the author' },
      }),
    ).toBe('Hi Ada, about {{name}} is not the author.');
  });

  it('leaves an unknown placeholder exactly as typed', () => {
    expect(
      renderResultNotificationMessage({
        template: 'Hi {{Name}} / {{ name }} / {{proposal_title}}.',
        values,
      }),
    ).toBe('Hi {{Name}} / {{ name }} / {{proposal_title}}.');
  });
});

describe('formatResultAmount', () => {
  it('formats the allocated figure in the proposal budget’s currency', () => {
    expect(
      formatResultAmount({
        allocated: '8000',
        budget: { amount: 12000, currency: 'EUR' },
        processCurrency: 'USD',
      }),
    ).toBe('€8,000');
  });

  it('prices an award to a proposal with no budget in the process currency', () => {
    expect(
      formatResultAmount({
        allocated: '500',
        budget: undefined,
        processCurrency: 'EUR',
      }),
    ).toBe('€500');
  });

  it('keeps the proposal budget’s currency over the process currency', () => {
    expect(
      formatResultAmount({
        allocated: '500',
        budget: { amount: 900, currency: 'GBP' },
        processCurrency: 'EUR',
      }),
    ).toBe('£500');
  });

  // The regression that matters: falling back to the budget would tell every
  // selected author they were awarded exactly what they asked for.
  it('never falls back to the requested budget when nothing was allocated', () => {
    expect(
      formatResultAmount({
        allocated: null,
        budget: { amount: 4500, currency: 'EUR' },
        processCurrency: 'EUR',
      }),
    ).toBe('');
  });

  it('returns empty when the allocation is unparseable', () => {
    expect(
      formatResultAmount({
        allocated: 'not-a-number',
        budget: {},
        processCurrency: 'USD',
      }),
    ).toBe('');
  });

  it('falls back to USD when neither currency is a real code', () => {
    expect(
      formatResultAmount({
        allocated: '100',
        budget: { amount: 100, currency: 'NOTACODE' },
        processCurrency: 'nope',
      }),
    ).toBe('$100');
  });
});

describe('selectResultNotificationTemplate', () => {
  const messages = {
    selected: 'You were selected',
    notSelected: 'Not this round',
  };

  it.each([
    ['selected', 'You were selected'],
    ['notSelected', 'Not this round'],
  ] as const)('pairs %s with its own copy', (outcome, expected) => {
    expect(selectResultNotificationTemplate({ messages, outcome })).toBe(
      expected,
    );
  });
});

describe('resolveResultAmount', () => {
  it('reads the allocated figure in the proposal budget’s currency', () => {
    expect(
      resolveResultAmount({
        allocated: '8000.50',
        budget: { amount: 12000, currency: 'EUR' },
        processCurrency: 'USD',
      }),
    ).toEqual({ amount: 8000.5, currency: 'EUR' });
  });

  it('falls back to the process currency', () => {
    expect(
      resolveResultAmount({
        allocated: '500',
        budget: undefined,
        processCurrency: 'GBP',
      }),
    ).toEqual({ amount: 500, currency: 'GBP' });
  });

  it('has no amount for a selection made without one', () => {
    expect(
      resolveResultAmount({
        allocated: null,
        budget: undefined,
        processCurrency: 'GBP',
      }),
    ).toEqual({ amount: null, currency: 'GBP' });
  });
});
