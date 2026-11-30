// @vitest-environment jsdom
import type { Proposal, SelectionCountRow } from '@op/common/client';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { SelectableProposalsTable } from './SelectableProposalsTable';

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

const renderTable = (selectedIds: string[]) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SelectableProposalsTable
        proposals={proposals}
        selectedIds={selectedIds}
        onToggle={() => {}}
        count={count}
        isCountOrder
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
      screen.getByRole('columnheader', { name: /^Points/ }).textContent,
    ).not.toContain('Each ballot');
  });
});
