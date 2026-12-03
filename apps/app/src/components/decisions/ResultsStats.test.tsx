import type { MoneyAmount } from '@op/common/client';
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { ResultsStats } from './ResultsStats';

const useSuspenseQuery = vi.fn();

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getResultsStats: { useSuspenseQuery: () => useSuspenseQuery() },
    },
  },
}));

const renderStats = (totalAllocated: MoneyAmount | null, membersVoted = 3) => {
  useSuspenseQuery.mockReturnValue([
    { membersVoted, proposalsFunded: 2, totalAllocated },
  ]);
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ResultsStats instanceId="instance" />
    </NextIntlClientProvider>,
  );
};

describe('ResultsStats', () => {
  afterEach(cleanup);

  it('shows the total allocated when money was allocated', () => {
    renderStats({ amount: 1000, currency: 'USD' });
    expect(screen.getByText('Total Allocated')).toBeTruthy();
  });

  it('shows the total in the currency the awards are in', () => {
    renderStats({ amount: 1000, currency: 'EUR' });
    expect(screen.getByText('€1,000')).toBeTruthy();
  });

  it('hides the total when the awards are in more than one currency', () => {
    renderStats(null);
    expect(screen.queryByText('Total Allocated')).toBeNull();
    expect(screen.getByText('Proposals Selected')).toBeTruthy();
  });

  it('hides the total allocated when nothing was allocated', () => {
    renderStats({ amount: 0, currency: 'USD' });
    expect(screen.queryByText('Total Allocated')).toBeNull();
    expect(screen.getByText('Proposals Selected')).toBeTruthy();
  });

  it('shows nothing when the selected count would stand alone', () => {
    renderStats({ amount: 0, currency: 'USD' }, 0);
    expect(screen.queryByText('Proposals Selected')).toBeNull();
  });
});
