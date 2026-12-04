// @vitest-environment jsdom
import type { Proposal } from '@op/common/client';
import { Dialog, DialogContent } from '@op/sense/Dialog';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { ExportProposalsPickStepSuspense } from './ExportProposalsPickStepSuspense';
import { ALL_CATEGORIES } from './proposalFilterQuery';

const INSTANCE_ID = '11111111-1111-4111-8111-111111111111';

const proposal = ({
  id,
  title,
  category,
}: {
  id: string;
  title: string;
  category: string;
}): Proposal => ({
  id,
  processInstanceId: INSTANCE_ID,
  profileId: id,
  visibility: 'VISIBLE',
  proposalData: {
    title,
    category: [category],
    budget: { amount: 400, currency: 'USD' },
    attachmentIds: [],
  },
  profile: { name: title },
  submittedBy: { id, slug: 'ana-ruiz', name: 'Ana Ruiz' },
  createdAt: '2026-11-02T12:00:00.000Z',
});

const PROPOSALS = [
  proposal({ id: 'water', title: 'Clean water', category: 'Health' }),
  proposal({ id: 'bikes', title: 'Bike lanes', category: 'Transit' }),
  proposal({ id: 'library', title: 'Library hours', category: 'Education' }),
];

vi.mock('@op/hooks', () => ({
  useDebounce: (value: string) => [value],
  useInfiniteScroll: () => ({ ref: () => {}, shouldShowTrigger: false }),
  useMediaQuery: () => false,
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getCategories: {
        usePrefetchQuery: () => {},
        useSuspenseQuery: () => [{ items: [] }],
      },
      listProposals: {
        useSuspenseInfiniteQuery: ({ search }: { search?: string }) => {
          const items = PROPOSALS.filter((item) =>
            (item.proposalData.title ?? '')
              .toLowerCase()
              .includes((search ?? '').toLowerCase()),
          );
          return [
            { pages: [{ items, total: items.length, next: null }] },
            {
              fetchNextPage: () => {},
              hasNextPage: false,
              isFetchingNextPage: false,
            },
          ];
        },
      },
    },
  },
}));

afterEach(cleanup);

describe('ExportProposalsPickStepSuspense', () => {
  it('checks the header box for the shown proposals only and shows a partial pick as mixed', async () => {
    const user = userEvent.setup();
    renderPickStep({ initialPickedIds: ['water'] });
    const selectAllShown = screen.getByRole('checkbox', {
      name: 'Select all shown',
    });

    expect(selectAllShown.getAttribute('aria-checked')).toBe('mixed');

    await user.type(screen.getByRole('searchbox'), 'bike');
    expect(selectAllShown.getAttribute('aria-checked')).toBe('false');

    await user.click(selectAllShown);
    expect(screen.getByText('2 of 3 proposals selected')).toBeTruthy();

    await user.click(selectAllShown);
    expect(screen.getByText('1 of 3 proposals selected')).toBeTruthy();
  });

  it('keeps the picks when the search changes, and reports each change', async () => {
    const user = userEvent.setup();
    const { onFilterChange } = renderPickStep({ initialPickedIds: [] });

    await user.click(screen.getByText('Clean water'));
    await user.click(
      screen.getByRole('checkbox', { name: 'Select Bike lanes' }),
    );
    expect(screen.getByText('2 of 3 proposals selected')).toBeTruthy();

    await user.type(screen.getByRole('searchbox'), 'lib');

    expect(screen.getByText('1 proposal')).toBeTruthy();
    expect(screen.getByText('2 of 3 proposals selected')).toBeTruthy();
    expect(onFilterChange).toHaveBeenCalledTimes(3);
  });

  it('clears every pick, the hidden ones too', async () => {
    const user = userEvent.setup();
    renderPickStep({ initialPickedIds: ['water', 'bikes'] });

    await user.type(screen.getByRole('searchbox'), 'water');
    await user.click(screen.getByRole('button', { name: 'Clear' }));

    expect(screen.getByText('0 of 3 proposals selected')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('shows the error in place of the picked count', () => {
    renderPickStep({ initialPickedIds: [], hasPickError: true });

    expect(screen.getByText('Pick at least one proposal.')).toBeTruthy();
    expect(screen.queryByText('0 of 3 proposals selected')).toBeNull();
  });

  it('shows one empty row when no proposal matches', async () => {
    const user = userEvent.setup();
    renderPickStep({ initialPickedIds: [] });

    await user.type(screen.getByRole('searchbox'), 'zzz');

    expect(screen.getByText('No proposals match')).toBeTruthy();
    expect(screen.getByText('0 proposals')).toBeTruthy();
    expect(
      screen
        .getByRole('checkbox', { name: 'Select all shown' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });
});

function renderPickStep({
  initialPickedIds,
  hasPickError = false,
}: {
  initialPickedIds: string[];
  hasPickError?: boolean;
}) {
  const onFilterChange = vi.fn();

  const PickStep = () => {
    const [pickedIds, setPickedIds] = useState<ReadonlySet<string>>(
      new Set(initialPickedIds),
    );

    return (
      <ExportProposalsPickStepSuspense
        processInstanceId={INSTANCE_ID}
        initialCategoryId={ALL_CATEGORIES}
        proposalCount={PROPOSALS.length}
        pickedIds={pickedIds}
        onPickedIdsChange={setPickedIds}
        hasPickError={hasPickError}
        onFilterChange={onFilterChange}
        onBack={() => {}}
        primaryAction={null}
      />
    );
  };

  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog open>
        <DialogContent>
          <PickStep />
        </DialogContent>
      </Dialog>
    </NextIntlClientProvider>,
  );

  return { onFilterChange };
}
