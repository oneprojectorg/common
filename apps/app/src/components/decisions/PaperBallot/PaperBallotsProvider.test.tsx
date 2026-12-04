// @vitest-environment jsdom
import type {
  ExternalBallotBatchSummary,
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

const { api, flags, useVoidMutation, toast, logger, dialog } = vi.hoisted(
  () => {
    interface VoidHook {
      onSuccess?: (voided: unknown) => void;
      onError?: (error: Error) => void;
    }

    const api: {
      options: unknown;
      batches: unknown[];
      optionsInputs: unknown[];
      voidInputs: unknown[];
      settleVoid: (outcome: { voided?: unknown; error?: Error }) => void;
    } = {
      options: null,
      batches: [],
      optionsInputs: [],
      voidInputs: [],
      settleVoid: () => {},
    };

    const useVoidMutation = (hook: VoidHook = {}) => ({
      isPending: false,
      mutate: (input: unknown) => {
        api.voidInputs.push(input);
        api.settleVoid = ({ voided, error }) => {
          if (error) {
            hook.onError?.(error);
          } else {
            hook.onSuccess?.(voided);
          }
        };
      },
    });

    const dialog: { onPrinted: () => void } = { onPrinted: () => {} };

    return {
      api,
      flags: { paperBallots: true },
      useVoidMutation,
      toast: { success: vi.fn(), error: vi.fn() },
      logger: { error: vi.fn(), warn: vi.fn() },
      dialog,
    };
  },
);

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
      voidExternalBallotBatch: { useMutation: useVoidMutation },
    },
  },
}));
vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: () => {}, shouldShowTrigger: false }),
}));
vi.mock('@op/sense/Toast', () => ({ toast }));
vi.mock('@op/logging/client', () => ({ logger }));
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
    onPrinted: () => void;
  }) => {
    dialog.onPrinted = onPrinted;
    return open ? <div role="dialog" aria-label="print dialog" /> : null;
  },
}));

const voidedBatch: ExternalBallotBatchSummary = {
  ...printedBatch,
  id: 'a7c9e1b3-4d6f-4082-b1c3-8e0a2c4f6d95',
  firstBallotNumber: 201,
  lastBallotNumber: 201,
  categoryName: null,
  locale: 'es',
  createdAt: '2026-11-09T09:30:00.000Z',
  voidedAt: '2026-11-10T08:00:00.000Z',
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
  batches = [voidedBatch, printedBatch],
  children,
}: {
  options?: ExternalBallotOptions;
  batches?: ExternalBallotBatchSummary[];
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
  api.voidInputs = [];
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
    'not_voting_phase',
    'selection_unconfirmed',
    'not_ranked',
    'rank_limit_missing',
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
      // The batches already printed can still be read and voided.
      expect(screen.getByRole('button', { name: 'Void unused' })).toBeTruthy();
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

    act(() => dialog.onPrinted());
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

    const [voided, printed] = screen.getAllByRole('listitem');

    expect(within(voided!).getByText('Sheet 000201')).toBeTruthy();
    expect(within(voided!).getByText('Español, printed Nov 9')).toBeTruthy();
    expect(within(printed!).getByText('Sheets 000001 to 000200')).toBeTruthy();
    expect(
      within(printed!).getByText(/, English, printed Nov 3/).textContent,
    ).toBe('District 5, English, printed Nov 3');
  });

  it('shows a voided batch as voided, with nothing left to void', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    const [voided, printed] = screen.getAllByRole('listitem');

    expect(within(voided!).getByText('1 voided')).toBeTruthy();
    expect(within(voided!).queryByRole('button')).toBeNull();
    expect(within(printed!).queryByText(/voided/)).toBeNull();
    expect(
      within(printed!).getByRole('button', { name: 'Void unused' }),
    ).toHaveProperty('disabled', false);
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

  it('voids a batch only after the admin confirms', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    fireEvent.click(screen.getByRole('button', { name: 'Void unused' }));

    const confirm = screen.getByRole('dialog', {
      name: 'Void 200 unused sheets?',
    });

    expect(
      within(confirm).getByText(
        'Common will stop accepting sheets 000001 to 000200 that it hasn’t counted yet. Do this when the leftover ballots are destroyed or lost. You can’t undo it.',
      ),
    ).toBeTruthy();
    expect(api.voidInputs).toEqual([]);

    fireEvent.click(
      within(confirm).getByRole('button', { name: 'Void sheets' }),
    );

    expect(api.voidInputs).toEqual([{ batchId: printedBatch.id }]);
    expect(toast.success).not.toHaveBeenCalled();

    act(() =>
      api.settleVoid({
        voided: { ...printedBatch, voidedAt: '2026-11-12T10:00:00.000Z' },
      }),
    );

    expect(toast.success).toHaveBeenCalledWith('200 sheets voided.');
  });

  it('voids nothing when the admin cancels', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    fireEvent.click(screen.getByRole('button', { name: 'Void unused' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(api.voidInputs).toEqual([]);
  });

  it('keeps the confirmation open and reports the generic error when the void fails', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    fireEvent.click(screen.getByRole('button', { name: 'Void unused' }));
    fireEvent.click(screen.getByRole('button', { name: 'Void sheets' }));
    act(() => api.settleVoid({ error: new Error('forbidden') }));

    expect(toast.error).toHaveBeenCalledWith('Something went wrong');
    expect(logger.error).toHaveBeenCalled();
    expect(
      screen.getByRole('dialog', { name: 'Void 200 unused sheets?' }),
    ).toBeTruthy();
  });

  it('offers no second print of a batch and no count of returned ballots', () => {
    renderPaperBallots({ children: <PrintedBallotBatches /> });

    expect(screen.queryByText(/Print again/)).toBeNull();
    expect(screen.queryByText(/counted/i)).toBeNull();
  });
});
