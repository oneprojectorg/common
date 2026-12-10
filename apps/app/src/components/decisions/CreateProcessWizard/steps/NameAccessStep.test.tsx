// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { NameAccessStep } from './NameAccessStep';

const renderStep = (name = '') => {
  const onNameChange = vi.fn();
  const onSubmit = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NameAccessStep
        name={name}
        onNameChange={onNameChange}
        onSubmit={onSubmit}
      />
    </NextIntlClientProvider>,
  );

  return {
    onNameChange,
    onSubmit,
    input: screen.getByLabelText('Process name'),
  };
};

const error = () => screen.queryByText(/Use at least/);

describe('NameAccessStep', () => {
  afterEach(cleanup);

  it('shows no error before the field is touched', () => {
    const { input } = renderStep();

    expect(error()).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });

  it('shows the error once a too-short name loses focus', async () => {
    const { input } = renderStep('ab');

    await userEvent.click(input);
    await userEvent.tab();

    expect(error()).not.toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('process-name-error');
  });

  it('shows the character counter only near the limit', () => {
    renderStep('a'.repeat(39));
    expect(screen.queryByText('39/50')).toBeNull();

    cleanup();
    const { input } = renderStep('a'.repeat(40));
    expect(screen.queryByText('40/50')).not.toBeNull();
    expect(input.getAttribute('aria-describedby')).toBe('process-name-count');
  });

  it('keeps a long enough name error-free after blur', async () => {
    const { input } = renderStep('Neighborhood Grants');

    await userEvent.click(input);
    await userEvent.tab();

    expect(error()).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('false');
  });
});
