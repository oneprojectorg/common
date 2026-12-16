// @vitest-environment jsdom
import type { Proposal, SelectionCountRow } from '@op/common/client';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { SelectableProposalsTable } from './SelectableProposalsTable';
import { useProposalAwards } from './useProposalAwards';

vi.mock('@op/hooks', () => ({ useMediaQuery: () => false }));
vi.mock('./selection/ProposalRowMenu', () => ({
  ProposalRowMenu: () => null,
}));

// Only the fields the table reads; the full Proposal is an API row.
const proposal = (id: string, title: string): Proposal =>
  ({
    id,
    profile: { name: title },
    proposalData: { title, budget: { amount: 400, currency: 'USD' } },
  }) as unknown as Proposal;

const row = (
  proposalId: string,
  position: number,
  isSelected: boolean,
  budgetAvailable: number,
): SelectionCountRow => ({
  proposalId,
  position,
  rankPoints: 10 - position,
  voteCount: 3,
  firstRankCount: 1,
  cost: 400,
  budgetAvailable,
  isSelected,
});

// Garden is taken, Library is skipped for cost, Mural is taken and draws the
// line, Orchard falls below it.
const proposals = [
  proposal('garden', 'Garden'),
  proposal('library', 'Library'),
  proposal('mural', 'Mural'),
  proposal('orchard', 'Orchard'),
];
const count = new Map(
  [
    row('garden', 1, true, 800),
    row('library', 2, false, 300),
    row('mural', 3, true, 400),
    row('orchard', 4, false, 0),
  ].map((item) => [item.proposalId, item]),
);

/** The table as the selection screen mounts it: with awards to enter. */
const AwardingTable = ({ currency }: { currency: string }) => {
  const selectedIds = ['garden', 'mural'];
  const awards = useProposalAwards({
    proposals,
    selectedIds,
    isEnabled: true,
    currency,
  });

  return (
    <SelectableProposalsTable
      proposals={proposals}
      selectedIds={selectedIds}
      onToggle={() => {}}
      count={count}
      isCountOrder
      currency={currency}
      awards={awards}
    />
  );
};

const renderTable = (
  selectedIds: string[],
  props: Partial<ComponentProps<typeof SelectableProposalsTable>> = {},
) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SelectableProposalsTable
        proposals={proposals}
        selectedIds={selectedIds}
        onToggle={() => {}}
        count={count}
        isCountOrder
        currency="USD"
        {...props}
      />
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe('SelectableProposalsTable with a count', () => {
  it('folds the proposals below the budget line until asked for them', async () => {
    const user = userEvent.setup();
    renderTable(['garden', 'mural']);

    expect(screen.getByText('Mural')).toBeTruthy();
    expect(screen.queryByText('Orchard')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: /1 proposal below the budget line/ }),
    );

    expect(screen.getByText('Orchard')).toBeTruthy();
  });

  it('keeps a selected proposal below the line in view', () => {
    renderTable(['garden', 'mural', 'orchard']);

    expect(screen.getByText('Orchard')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /below the budget line/ }),
    ).toBeNull();
  });

  it('marks only a proposal passed over above the line as skipped', () => {
    renderTable(['garden', 'mural', 'orchard']);

    expect(screen.getAllByText('Skipped')).toHaveLength(1);
  });

  it('names each column hint for its column', () => {
    renderTable(['garden', 'mural']);

    expect(screen.getByRole('button', { name: 'About Points' })).toBeTruthy();
    expect(
      screen.getByRole('columnheader', { name: 'Points' }).textContent,
    ).not.toContain('Each ballot');
  });

  // The proposals asked in USD; the budget they were measured against is the
  // process's.
  it('prices what the budget had left in the process currency', () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AwardingTable currency="EUR" />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByText('Costs $400. Only €300 was left when its turn came.'),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: /below the budget line/ })
        .getAttribute('title'),
    ).toBe('Budget line. €0 is left.');
  });

  it('shows a count taken in a custom unit in that unit, not in money', () => {
    const hours = { kind: 'custom', label: 'hours' } as const;
    const inHours = new Map(
      [...count].map(([id, item]) => [id, { ...item, unit: hours }]),
    );
    renderTable(['garden', 'mural'], { count: inHours, currency: 'USD' });

    expect(
      screen.getByText(
        'Costs 400 hours. Only 300 hours was left when its turn came.',
      ),
    ).toBeTruthy();
    expect(screen.getAllByText('400 hours').length).toBeGreaterThan(0);
    expect(
      screen
        .getByRole('button', { name: /below the budget line/ })
        .getAttribute('title'),
    ).toBe('Budget line. 0 hours is left.');
  });

  it('runs the budget line across every column', () => {
    renderTable(['garden', 'mural']);

    const line = screen
      .getByRole('button', { name: /below the budget line/ })
      .closest('td');

    expect(line?.colSpan).toBe(screen.getAllByRole('columnheader').length);
  });
});

describe('SelectableProposalsTable with a count that ran no budget', () => {
  const rankedCount = new Map(
    [...count.values()].map(
      ({ cost, budgetAvailable, ...ranked }): [string, SelectionCountRow] => [
        ranked.proposalId,
        { ...ranked, isSelected: true },
      ],
    ),
  );

  it('shows each place and its points without a cost or a budget line', () => {
    renderTable(['garden', 'library', 'mural'], { count: rankedCount });

    expect(screen.getByRole('columnheader', { name: 'Points' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Cost' })).toBeNull();
    const orchard = screen.getByText('Orchard').closest('tr');
    expect(orchard?.textContent).toContain('4');
    expect(orchard?.textContent).toContain('6');
    expect(
      screen.queryByRole('button', { name: /below the budget line/ }),
    ).toBeNull();
    expect(screen.queryByText('The count selected this.')).toBeNull();
  });

  it('keeps the proposals the count left out in view', () => {
    const topTwo = new Map(
      [...rankedCount].filter(([, item]) => item.position <= 2),
    );
    renderTable(['garden', 'library'], { count: topTwo });

    expect(screen.getByText('Mural')).toBeTruthy();
    expect(screen.getByText('Orchard')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /below the budget line/ }),
    ).toBeNull();
  });
});

describe('SelectableProposalsTable without a count', () => {
  it('shows amount and category in place of the count columns', () => {
    renderTable([], { count: undefined, isCountOrder: false });

    expect(screen.getByRole('columnheader', { name: 'Amount' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Category' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Points' })).toBeNull();
    expect(screen.getByText('Orchard')).toBeTruthy();
    expect(screen.queryByText('Skipped')).toBeNull();
  });
});
