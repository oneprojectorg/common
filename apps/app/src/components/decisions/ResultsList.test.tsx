// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { ResultsList } from './ResultsList';

interface ResultItem {
  id: string;
  profileId: string;
  allocated: string | null;
  voteCount?: number;
  selectionRank?: number | null;
  rankPoints?: number | null;
}

const plainItem: ResultItem = {
  id: 'proposal-1',
  profileId: 'profile-1',
  allocated: null,
  voteCount: 7,
  selectionRank: 1,
  rankPoints: null,
};

const rankedItem: ResultItem = {
  ...plainItem,
  voteCount: 129,
  rankPoints: 336,
};

const results = vi.hoisted(
  (): { items: ResultItem[]; membersVoted: number } => ({
    items: [],
    membersVoted: 0,
  }),
);

vi.mock('@op/api/client', () => ({
  trpc: {
    useSuspenseQueries: () => [
      [
        { items: results.items, total: results.items.length },
        { membersVoted: results.membersVoted },
      ],
    ],
  },
}));

vi.mock(
  '@/components/projects/ProposalProjects/useProposalProjectActions',
  () => ({
    useProposalProjectActions: () => ({
      getAction: () => null,
      getSelectControl: () => null,
      isSelected: () => false,
      bar: null,
    }),
  }),
);

vi.mock('./BudgetDisplay', () => ({
  getAllocatedAmount: () => ({ amount: 500, currency: 'USD' }),
}));

vi.mock('@/utils/formatting', () => ({
  formatAwardedAmount: () => '$500',
}));

vi.mock('./proposalContentUtils', () => ({
  resolveProposalSystemFields: () => ({}),
}));

vi.mock('./ProposalCard', () => ({
  ProposalCardView: ({
    showDescription,
    headerBadge,
    status,
    totalVotes,
    awardedLabel,
  }: {
    showDescription?: boolean;
    headerBadge?: ReactNode;
    status?: ReactNode;
    totalVotes?: number;
    awardedLabel?: ReactNode;
  }) => (
    <div>
      {showDescription ? 'card with preview' : 'card without preview'}
      <div data-testid="header">{headerBadge}</div>
      <div data-testid="status">{status}</div>
      <div data-testid="votes">{totalVotes}</div>
      <div data-testid="awarded">{awardedLabel}</div>
    </div>
  ),
}));

vi.mock('./ProposalSheet/proposalSheetState', () => ({
  useOpenProposalInSheet: () => () => undefined,
}));

beforeEach(() => {
  results.items = [plainItem];
  results.membersVoted = 0;
});
afterEach(cleanup);

const renderList = (display: 'titles' | 'full' = 'full') =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ResultsList
        slug="decision"
        instanceId="instance-1"
        processCurrency="USD"
        display={display}
      />
    </NextIntlClientProvider>,
  );

const slot = (name: string) => screen.getByTestId(name).textContent;

describe('ResultsList', () => {
  it('leaves out the preview when the phase shows titles only', () => {
    renderList('titles');
    expect(screen.getByText('card without preview')).toBeTruthy();
  });

  it('shows the preview when the phase shows the full entries', () => {
    renderList('full');
    expect(screen.getByText('card with preview')).toBeTruthy();
  });

  it('heads a ranked result with its place, points and voters', () => {
    results.items = [{ ...rankedItem, allocated: '500' }];
    results.membersVoted = 200;
    renderList();

    expect(slot('header')).toBe('Place 1336 points from 129 voters');
    expect(slot('status')).toBe('$500 Awarded');
    expect(slot('votes')).toBe('');
    expect(slot('awarded')).toBe('');
  });

  it('shows only the points of a ranked result where votes are hidden', () => {
    results.items = [rankedItem];
    renderList();

    expect(slot('header')).toBe('Place 1336 points');
  });

  it('keeps the votes row and no header badge on a result without points', () => {
    results.items = [{ ...plainItem, allocated: '500' }];
    results.membersVoted = 200;
    renderList();

    expect(slot('header')).toBe('');
    expect(slot('status')).toBe('');
    expect(slot('votes')).toBe('7');
    expect(slot('awarded')).toBe('$500 Awarded');
  });
});
