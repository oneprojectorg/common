// @vitest-environment jsdom
import type {
  ExternalBallotBatchListItem,
  ExternalBallotOptions,
} from '@op/api/encoders';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { PaperBallotsProvider, usePaperBallots } from './PaperBallotsProvider';
import { PrintBallotsAction } from './PrintBallotsAction';
import { PrintedBallotBatches } from './PrintedBallotBatches';
import {
  PROCESS_INSTANCE_ID,
  printOptions,
  printedBatch,
} from './paperBallotTestData';

// Sheets 000001 to 000200, 37 of them counted.
const countedBatch: ExternalBallotBatchListItem = {
  ...printedBatch,
  countedCount: 37,
};

const { api, flags, dialog } = vi.hoisted(() => {
  const api: {
    options: unknown;
    batches: unknown[];
    optionsInputs: unknown[];
  } = {
    options: null,
    batches: [],
    optionsInputs: [],
  };

  const dialog: {
    onPrinted: (batch: { firstBallotNumber: number }) => void;
  } = { onPrinted: () => {} };

  return { api, flags: { paperBallots: true }, dialog };
});

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) =>
    key === 'paper-ballots' && flags.paperBallots,
}));
vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getExternalBallotOptions: {
        useSuspenseQuery: (input: unknown) => {
          api.optionsInputs.push(input);
          return [api.options];
        },
      },
      listExternalBallotBatches: {
        useSuspenseInfiniteQuery: () => [
          { pages: [{ items: api.batches, next: null }] },
          {
            fetchNextPage: async () => {},
            hasNextPage: false,
            isFetchingNextPage: false,
          },
        ],
      },
    },
  },
}));
vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: () => {}, shouldShowTrigger: false }),
}));
vi.mock('@/components/LocaleChooser', () => ({
  localeDisplayNames: { en: 'English', es: 'Español' },
}));
// Covered by its own test; here it only shows whether the provider opened it.
vi.mock('./PrintBallotsDialog', () => ({
  PrintBallotsDialog: ({
    open,
    onPrinted,
  }: {
    open: boolean;
    onPrinted: (batch: { firstBallotNumber: number }) => void;
  }) => {
    dialog.onPrinted = onPrinted;
    return open ? <div role="dialog" aria-label="print dialog" /> : null;
  },
}));

const singleSheetBatch: ExternalBallotBatchListItem = {
  ...printedBatch,
  countedCount: 0,
  id: 'a7c9e1b3-4d6f-4082-b1c3-8e0a2c4f6d95',
  firstBallotNumber: 201,
  lastBallotNumber: 201,
  categoryName: null,
  locale: 'es',
  createdAt: '2026-11-09T09:30:00.000Z',
};

const TabState = () => {
  const paperBallots = usePaperBallots();

  return (
    <>
      <p>{paperBallots?.isTabSelected ? 'tab selected' : 'tab not selected'}</p>
      {paperBallots ? (
        <button
          type="button"
          onClick={() => paperBallots.setIsTabSelected(false)}
        >
          leave tab
        </button>
      ) : null}
    </>
  );
};

const renderPaperBallots = ({
  // Sheets 000001 to 000201 are printed.
  options = { ...printOptions, nextBallotNumber: 202 },
  batches = [singleSheetBatch, countedBatch],
  children,
}: {
  options?: ExternalBallotOptions;
  batches?: ExternalBallotBatchListItem[];
  children: ReactNode;
}) => {
  api.options = options;
  api.batches = batches;

  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <PaperBallotsProvider processInstanceId={PROCESS_INSTANCE_ID}>
        {children}
      </PaperBallotsProvider>
    </NextIntlClientProvider>,
  );
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  flags.paperBallots = true;
  api.optionsInputs = [];
});

describe('PaperBallotsProvider', () => {
  it('renders nothing of the feature and reads nothing while the flag is off', () => {
    flags.paperBallots = false;

    const { container } = renderPaperBallots({
      children: (
        <>
          <PrintBallotsAction />
          <PrintedBallotBatches />
        </>
      ),
    });

    expect(container.textContent).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.optionsInputs).toEqual([]);
  });

  it('renders nothing of the feature outside a provider', () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <PrintBallotsAction />
        <PrintedBallotBatches />
      </NextIntlClientProvider>,
    );

    expect(container.textContent).toBe('');
  });

  it('opens the print dialog from the Print ballots button', () => {
    renderPaperBallots({ children: <PrintBallotsAction /> });

    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Print ballots' }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(api.optionsInputs).toContainEqual({
      processInstanceId: PROCESS_INSTANCE_ID,
    });
  });

  it.each([
    'not_published',
    'not_enabled',
    'selection_unconfirmed',
    'no_proposals',
  ] as const)(
    'hides both print buttons while "%s" blocks a print',
    (blocker) => {
      renderPaperBallots({
        options: { ...printOptions, blocker },
        children: (
          <>
            <PrintBallotsAction />
            <PrintedBallotBatches />
          </>
        ),
      });

      expect(
        screen.queryByRole('button', { name: 'Print ballots' }),
      ).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Print new ballots' }),
      ).toBeNull();
      // The batches already printed can still be read.
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
    },
  );

  it('selects the paper ballots tab after a print and closes the dialog when the tab is left', () => {
    renderPaperBallots({
      children: (
        <>
          <PrintBallotsAction />
          <TabState />
        </>
      ),
    });

    fireEvent.click(screen.getByRole('button', { name: 'Print ballots' }));
    expect(screen.getByText('tab not selected')).toBeTruthy();

    act(() => dialog.onPrinted(singleSheetBatch));
    expect(screen.getByText('tab selected')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'leave tab' }));
    expect(screen.getByText('tab not selected')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PrintedBallotBatches', () => {
  it('lists each batch with its sheets, category, language and print date', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    expect(
      screen.getByRole('heading', { name: '201 ballots printed' }),
    ).toBeTruthy();

    const [single, printed] = screen.getAllByRole('listitem');

    expect(within(single!).getByText('Sheet 000201')).toBeTruthy();
    expect(within(single!).getByText('Español, printed Nov 9')).toBeTruthy();
    expect(within(printed!).getByText('Sheets 000001 to 000200')).toBeTruthy();
    expect(
      within(printed!).getByText(/, English, printed Nov 3/).textContent,
    ).toBe('District 5, English, printed Nov 3');
  });

  it('counts zero ballots before the first print', () => {
    renderPaperBallots({
      options: { ...printOptions, nextBallotNumber: 1 },
      batches: [],
      children: <PrintedBallotBatches />,
    });

    expect(
      screen.getByRole('heading', { name: '0 ballots printed' }),
    ).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toEqual([]);
  });

  it('opens the print dialog from Print new ballots', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    fireEvent.click(screen.getByRole('button', { name: 'Print new ballots' }));

    expect(screen.getByRole('dialog', { name: 'print dialog' })).toBeTruthy();
  });

  it('marks the batches printed from this page as new, also when the list mounts after the print', () => {
    const ListAfterPrint = () =>
      usePaperBallots()?.isTabSelected ? <PrintedBallotBatches /> : null;
    renderPaperBallots({ children: <ListAfterPrint /> });

    expect(screen.queryAllByRole('listitem')).toEqual([]);

    // The batch is in the list by the time the print dialog returns.
    act(() => dialog.onPrinted(singleSheetBatch));

    const [single, printed] = screen.getAllByRole('listitem');
    expect(single?.className).toContain('animate-row-added');
    expect(printed?.className).not.toContain('animate-row-added');
  });

  it('marks no batch as new before a print', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    expect(
      screen
        .getAllByRole('listitem')
        .filter((row) => row.className.includes('animate-row-added')),
    ).toEqual([]);
  });

  it('shows how many sheets of each batch are counted', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    const [single, printed] = screen.getAllByRole('listitem');

    expect(within(single!).getByText('0 of 1 counted')).toBeTruthy();
    expect(within(printed!).getByText('37 of 200 counted')).toBeTruthy();
  });

  it('offers no second print of a batch', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    expect(screen.queryByText(/Print again/)).toBeNull();
  });
});
