// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { HowResultsWereCountedButton } from './HowResultsWereCountedButton';

const results = vi.hoisted(() => ({ isCountedByPoints: false }));

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getInstanceResults: {
        useSuspenseQuery: () => [
          { isCountedByPoints: results.isCountedByPoints },
        ],
      },
    },
  },
}));

afterEach(cleanup);

const renderButton = (isCountedByPoints: boolean) => {
  results.isCountedByPoints = isCountedByPoints;
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <HowResultsWereCountedButton instanceId="instance-1" />
    </NextIntlClientProvider>,
  );
};

describe('HowResultsWereCountedButton', () => {
  it('renders nothing for results that were not counted by points', () => {
    const { container } = renderButton(false);
    expect(container.childElementCount).toBe(0);
  });

  it('opens the explanation of the count and closes it again', () => {
    renderButton(true);
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'How results were counted' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Points decide the order' }),
    ).toBeTruthy();
    expect(screen.getByText('60 points')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'See the results' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
