// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { SelectionCountStats } from './SelectionCountStats';

const useSuspenseQuery = vi.fn();

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getVotingProgress: { useSuspenseQuery: () => useSuspenseQuery() },
    },
  },
}));

const renderStats = (
  props: Partial<ComponentProps<typeof SelectionCountStats>> = {},
) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SelectionCountStats
        processInstanceId="instance"
        numSelected={4}
        allocated={{ amount: 1500, currency: 'EUR' }}
        processBudget={5000}
        {...props}
      />
    </NextIntlClientProvider>,
  );

describe('SelectionCountStats', () => {
  afterEach(() => {
    cleanup();
    useSuspenseQuery.mockReset();
  });

  it('shows the turnout, the selection and the awards against the budget', () => {
    useSuspenseQuery.mockReturnValue([
      { participantsVotedCount: 412, participantsEligibleCount: 581 },
    ]);
    const { container } = renderStats();

    expect(container.textContent).toContain('412 of 581');
    expect(screen.getByText('Proposals Selected')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(container.textContent).toContain('€1,500 of €5,000');
  });

  it('shows the awards alone when the process has no budget', () => {
    useSuspenseQuery.mockReturnValue([
      { participantsVotedCount: 412, participantsEligibleCount: 581 },
    ]);
    const { container } = renderStats({ processBudget: undefined });

    expect(container.textContent).toContain('€1,500');
    expect(container.textContent).not.toContain('€1,500 of');
  });

  it('leaves the total out when the list takes no awards', () => {
    useSuspenseQuery.mockReturnValue([
      { participantsVotedCount: 412, participantsEligibleCount: 581 },
    ]);
    renderStats({ allocated: null });

    expect(screen.queryByText('Total Allocated')).toBeNull();
  });

  it('keeps the other figures when the turnout fails to load', () => {
    useSuspenseQuery.mockImplementation(() => {
      throw new Error('turnout failed');
    });
    renderStats();

    expect(screen.queryByText('Participants voted')).toBeNull();
    expect(screen.getByText('Proposals Selected')).toBeTruthy();
  });

  // The footer announces the count; the total changes on every keystroke.
  it('is not a live region', () => {
    useSuspenseQuery.mockReturnValue([
      { participantsVotedCount: 412, participantsEligibleCount: 581 },
    ]);
    const { container } = renderStats();

    expect(container.querySelector('[aria-live]')).toBeNull();
  });
});
