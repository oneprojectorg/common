// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { ResultsList } from './ResultsList';

vi.mock('@op/api/client', () => ({
  trpc: {
    useSuspenseQueries: () => [
      [
        {
          items: [
            { id: 'proposal-1', profileId: 'profile-1', allocated: null },
          ],
          total: 1,
          isCountedByPoints: false,
        },
        { membersVoted: 0 },
      ],
    ],
  },
}));

vi.mock('./ProposalCard', () => ({
  ProposalCardView: ({ showDescription }: { showDescription?: boolean }) => (
    <div>{showDescription ? 'card with preview' : 'card without preview'}</div>
  ),
}));

vi.mock('./ProposalSheet/proposalSheetState', () => ({
  useOpenProposalInSheet: () => () => undefined,
}));

afterEach(cleanup);

const renderList = (display: 'titles' | 'full') =>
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

describe('ResultsList', () => {
  it('leaves out the preview when the phase shows titles only', () => {
    renderList('titles');
    expect(screen.getByText('card without preview')).toBeTruthy();
  });

  it('shows the preview when the phase shows the full entries', () => {
    renderList('full');
    expect(screen.getByText('card with preview')).toBeTruthy();
  });
});
