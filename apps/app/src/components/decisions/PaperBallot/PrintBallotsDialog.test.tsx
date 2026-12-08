// @vitest-environment jsdom
import type {
  ExternalBallotOptions,
  CreatedExternalBallotBatch,
} from '@op/api/encoders';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { PrintBallotsDialog } from './PrintBallotsDialog';
import {
  DISTRICT_5_ID,
  DISTRICT_6_ID,
  PROCESS_INSTANCE_ID,
  printOptions,
  printedBatch,
  snapshot,
} from './paperBallotTestData';

const { api, useCreateMutation, toast, logger, sheets } = vi.hoisted(() => {
  interface CreateHook {
    onSuccess?: (created: unknown, input: unknown) => void;
    onError?: (error: Error) => void;
  }

  interface SheetsProps {
    firstSheetNumber: number;
    count: number;
    locale: string;
    onReady: () => void;
    onError: (error: unknown) => void;
  }

  const api: {
    options: unknown;
    snapshot: unknown;
    previewInputs: unknown[];
    createInputs: unknown[];
    settleCreate: (outcome: { created?: unknown; error?: Error }) => void;
  } = {
    options: null,
    snapshot: null,
    previewInputs: [],
    createInputs: [],
    settleCreate: () => {},
  };

  const useCreateMutation = (hook: CreateHook = {}) => ({
    isPending: false,
    mutate: (input: unknown) => {
      api.createInputs.push(input);
      api.settleCreate = ({ created, error }) => {
        if (error) {
          hook.onError?.(error);
        } else {
          hook.onSuccess?.(created, input);
        }
      };
    },
  });

  const sheets: { mounted: SheetsProps[] } = { mounted: [] };

  return {
    api,
    useCreateMutation,
    toast: { success: vi.fn(), error: vi.fn() },
    logger: { error: vi.fn(), warn: vi.fn() },
    sheets,
  };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getExternalBallotOptions: { useSuspenseQuery: () => [api.options] },
      getExternalBallotPreview: {
        useSuspenseQuery: (input: unknown) => {
          api.previewInputs.push(input);
          return [api.snapshot];
        },
      },
      createExternalBallotBatch: { useMutation: useCreateMutation },
    },
  },
}));
vi.mock('@op/sense/Toast', () => ({ toast }));
vi.mock('@op/logging/client', () => ({ logger }));
// The real sheets wait on fonts; the dialog only has to mount them and print when they report ready.
vi.mock('./BallotSheets', () => ({
  BallotSheets: (props: (typeof sheets.mounted)[number]) => {
    sheets.mounted.push(props);
    return <div data-testid="ballot-sheets" />;
  },
}));
// The chooser pulls in the router; the dialog only reads its language names.
vi.mock('@/components/LocaleChooser', () => ({
  localeDisplayNames: {
    en: 'English',
    es: 'Español',
    fr: 'Français',
    pt: 'Português',
    bn: 'বাংলা',
    so: 'Af-Soomaali',
    ar: 'العربية',
    hu: 'Magyar',
  },
}));

const print = vi.fn();
const onOpenChange = vi.fn();
const onPrinted = vi.fn();

const created: CreatedExternalBallotBatch = {
  batch: { ...printedBatch, firstBallotNumber: 301, lastBallotNumber: 303 },
  snapshot,
  logoUrl: null,
  decisionUrl: printOptions.decisionUrl,
};

const renderDialog = async (options: ExternalBallotOptions = printOptions) => {
  api.options = options;
  api.snapshot = snapshot;

  await act(async () => {
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <PrintBallotsDialog
          processInstanceId={PROCESS_INSTANCE_ID}
          open
          onOpenChange={onOpenChange}
          onPrinted={onPrinted}
        />
      </NextIntlClientProvider>,
    );
  });
};

const quantityField = () => screen.getByLabelText('Number of ballots');

const typeQuantity = (value: string) =>
  fireEvent.change(quantityField(), { target: { value } });

// The preview suspends on the dictionary of the ballot language.
const showPreview = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  });
};

beforeEach(() => {
  // jsdom's own `print` only logs that it is not implemented.
  window.print = print;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  api.previewInputs = [];
  api.createInputs = [];
  sheets.mounted = [];
});

describe('PrintBallotsDialog setup', () => {
  it('offers the categories, the app languages and 50 ballots numbered from the next sheet', async () => {
    await renderDialog();

    expect(screen.getByRole('heading', { name: 'Print ballots' })).toBeTruthy();
    expect(
      optionsOf(screen.getByLabelText('Category')).map(
        (option) => option.label,
      ),
    ).toEqual(['District 5', 'District 6']);
    expect(screen.getByLabelText<HTMLSelectElement>('Language').value).toBe(
      'en',
    );
    expect(
      optionsOf(screen.getByLabelText('Language')).map(
        (option) => option.label,
      ),
    ).toContain('Español');
    expect(
      screen.getByLabelText<HTMLInputElement>('Number of ballots').value,
    ).toBe('50');
    expect(screen.getByText('Sheets 000201 to 000250')).toBeTruthy();
    expect(screen.getByText('Print every ballot from here')).toBeTruthy();
  });

  it('shows no category field when the phase has one ballot for the whole decision', async () => {
    await renderDialog({
      ...printOptions,
      categories: [],
      isCategoryRequired: false,
    });

    expect(screen.queryByLabelText('Category')).toBeNull();
    expect(screen.getByLabelText('Language')).toBeTruthy();
  });

  it('cannot choose a category that has no proposals', async () => {
    await renderDialog({
      ...printOptions,
      categories: [
        { id: DISTRICT_5_ID, name: 'District 5', proposalCount: 0 },
        { id: DISTRICT_6_ID, name: 'District 6', proposalCount: 3 },
      ],
    });

    const select = screen.getByLabelText<HTMLSelectElement>('Category');

    expect(select.value).toBe(DISTRICT_6_ID);
    expect(select.options[0]?.disabled).toBe(true);
  });

  it('names the sheets a count gets, one sheet or a range', async () => {
    await renderDialog();

    typeQuantity('1');
    expect(screen.getByText('Sheet 000201')).toBeTruthy();

    typeQuantity('500');
    expect(screen.getByText('Sheets 000201 to 000700')).toBeTruthy();
  });

  it('shows the limit for a count it cannot use, and the error only after Preview is refused', async () => {
    await renderDialog();

    typeQuantity('501');
    expect(screen.getByText('Up to 500 at a time')).toBeTruthy();
    expect(quantityField().getAttribute('aria-invalid')).toBeNull();

    await showPreview();

    expect(screen.getByText('Enter a number from 1 to 500.')).toBeTruthy();
    expect(quantityField().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(quantityField());
    expect(screen.getByRole('heading', { name: 'Print ballots' })).toBeTruthy();

    typeQuantity('12');

    expect(screen.getByText('Sheets 000201 to 000212')).toBeTruthy();
    expect(quantityField().getAttribute('aria-invalid')).toBeNull();
  });

  it.each(['0', '', '1e2', '2.5', 'abc'])(
    'refuses the count "%s"',
    async (value) => {
      await renderDialog();

      typeQuantity(value);
      await showPreview();

      expect(screen.getByText('Enter a number from 1 to 500.')).toBeTruthy();
    },
  );

  it('closes on Cancel', async () => {
    await renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('PrintBallotsDialog preview', () => {
  it('previews the chosen ballot and pages over its sheets', async () => {
    await renderDialog();

    fireEvent.change(screen.getByLabelText('Category'), {
      target: { value: DISTRICT_6_ID },
    });
    fireEvent.change(screen.getByLabelText('Language'), {
      target: { value: 'fr' },
    });
    typeQuantity('3');
    await showPreview();

    expect(
      screen.getByRole('heading', { name: 'Print 3 ballots' }),
    ).toBeTruthy();
    expect(
      screen.getByText(/, Français, sheets 000201 to 000203\./).textContent,
    ).toBe('District 6, Français, sheets 000201 to 000203.');
    expect(api.previewInputs.at(-1)).toEqual({
      processInstanceId: PROCESS_INSTANCE_ID,
      taxonomyTermId: DISTRICT_6_ID,
    });
    // The sheet is drawn in the ballot language, not the page language.
    expect(
      (await screen.findByText('Comment voter')).closest('[lang]'),
    ).toHaveProperty('lang', 'fr');

    const previous = screen.getByRole('button', { name: 'Previous ballot' });
    const next = screen.getByRole('button', { name: 'Next ballot' });

    expect(screen.getByText('Ballot 1 of 3, sheet 000201')).toBeTruthy();
    expect(
      screen.getByRole('img', { name: 'Ballot for District 6, sheet 000201' }),
    ).toBeTruthy();
    expect(previous).toHaveProperty('disabled', true);

    fireEvent.click(next);
    expect(screen.getByText('Ballot 2 of 3, sheet 000202')).toBeTruthy();
    expect(previous).toHaveProperty('disabled', false);

    fireEvent.click(next);
    expect(screen.getByText('Ballot 3 of 3, sheet 000203')).toBeTruthy();
    expect(
      document.querySelector('.ballot-sheet-sheet-number')?.textContent,
    ).toBe('N° 000203');
    expect(next).toHaveProperty('disabled', true);
    expect(document.activeElement).toBe(previous);
  });

  it('titles a print of one ballot in the singular', async () => {
    await renderDialog({
      ...printOptions,
      categories: [],
      isCategoryRequired: false,
    });

    typeQuantity('1');
    await showPreview();

    expect(
      screen.getByRole('heading', { name: 'Print 1 ballot' }),
    ).toBeTruthy();
    expect(screen.getByText('English, sheet 000201.')).toBeTruthy();
    expect(
      screen.getByRole('img', { name: 'Ballot, sheet 000201' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next ballot' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('goes back to the setup with the entries kept', async () => {
    await renderDialog();

    typeQuantity('7');
    await showPreview();
    // The Preview button left with the setup; the dialog takes the focus back.
    expect(document.activeElement).toBe(screen.getByRole('dialog'));

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    expect(screen.getByRole('heading', { name: 'Print ballots' })).toBeTruthy();
    expect(
      screen.getByLabelText<HTMLInputElement>('Number of ballots').value,
    ).toBe('7');
  });
});

describe('PrintBallotsDialog print', () => {
  it('records the batch, opens the print dialog only when the sheets are ready, then reports the sheets the batch got', async () => {
    await renderDialog();

    typeQuantity('3');
    await showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Print 3 ballots' }));

    expect(api.createInputs).toEqual([
      {
        processInstanceId: PROCESS_INSTANCE_ID,
        taxonomyTermId: DISTRICT_5_ID,
        locale: 'en',
        count: 3,
      },
    ]);
    expect(screen.queryByTestId('ballot-sheets')).toBeNull();
    expect(print).not.toHaveBeenCalled();

    act(() => api.settleCreate({ created }));

    // Another admin printed in between: the batch starts at 301, not at the previewed 201.
    expect(sheets.mounted.at(-1)).toMatchObject({
      firstSheetNumber: 301,
      count: 3,
      locale: 'en',
    });
    expect(print).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    act(() => sheets.mounted.at(-1)?.onReady());

    expect(print).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith(
      'Sheets 000301 to 000303 sent to print.',
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onPrinted.mock.calls).toEqual([[created.batch]]);
    // Still mounted, so the browser can print the sheets again.
    expect(screen.getByTestId('ballot-sheets')).toBeTruthy();
  });

  it('reports sheets that cannot render and lets the admin print again or close', async () => {
    await renderDialog();

    await showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Print 50 ballots' }));
    act(() => api.settleCreate({ created }));
    act(() => sheets.mounted.at(-1)?.onError(new Error('no strings')));

    expect(print).not.toHaveBeenCalled();
    expect(onPrinted).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Something went wrong');
    expect(screen.queryByTestId('ballot-sheets')).toBeNull();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('prints the ballot of the whole decision with no category', async () => {
    await renderDialog({
      ...printOptions,
      categories: [],
      isCategoryRequired: false,
    });

    await showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Print 50 ballots' }));

    expect(api.createInputs).toEqual([
      {
        processInstanceId: PROCESS_INSTANCE_ID,
        taxonomyTermId: undefined,
        locale: 'en',
        count: 50,
      },
    ]);
  });

  it('offers the ballot of the whole decision first when a voter needs no category', async () => {
    await renderDialog({ ...printOptions, isCategoryRequired: false });

    const category = screen.getByLabelText('Category');

    expect(optionsOf(category).map((option) => option.text)).toEqual([
      'All categories',
      'District 5',
      'District 6',
    ]);

    await showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Print 50 ballots' }));

    expect(api.createInputs).toEqual([
      {
        processInstanceId: PROCESS_INSTANCE_ID,
        taxonomyTermId: undefined,
        locale: 'en',
        count: 50,
      },
    ]);
  });

  it('offers no ballot of the whole decision when every voter needs a category', async () => {
    await renderDialog();

    expect(
      optionsOf(screen.getByLabelText('Category')).map((option) => option.text),
    ).toEqual(['District 5', 'District 6']);
  });

  it('stays open from the print action until the print dialog returns', async () => {
    await renderDialog();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    onOpenChange.mockClear();

    await showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Print 50 ballots' }));

    // The batch is being created.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();

    // The batch exists and its sheets are loading.
    act(() => api.settleCreate({ created }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(print).not.toHaveBeenCalled();

    act(() => sheets.mounted.at(-1)?.onReady());
    expect(print).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('can close again after a print that failed', async () => {
    await renderDialog();

    await showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Print 50 ballots' }));
    act(() => api.settleCreate({ error: new Error('conflict') }));

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('reports a failed print with the generic error and mounts no sheets', async () => {
    await renderDialog();

    await showPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Print 50 ballots' }));
    act(() => api.settleCreate({ error: new Error('conflict') }));

    expect(toast.error).toHaveBeenCalledWith('Something went wrong');
    expect(logger.error).toHaveBeenCalled();
    expect(screen.queryByTestId('ballot-sheets')).toBeNull();
    expect(print).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('offers no second print of a batch', async () => {
    await renderDialog();

    expect(screen.queryByText(/Print again/)).toBeNull();

    await showPreview();

    expect(screen.queryByText(/Print again/)).toBeNull();
  });
});

const optionsOf = (select: HTMLElement) =>
  select instanceof HTMLSelectElement ? [...select.options] : [];
