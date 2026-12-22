// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import type { ExportProposalsRunInput } from './useExportProposalsRun';
import {
  PDF_EXPORT_MAX_PROPOSALS,
  isOverPdfExportLimit,
  usePrintProposalsRun,
} from './usePrintProposalsRun';

const { fetchProposals, toastError } = vi.hoisted(() => ({
  fetchProposals: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      decision: { listProposalsWithContent: { fetch: fetchProposals } },
    }),
  },
}));
vi.mock('@op/sense/Toast', () => ({ toast: { error: toastError } }));
vi.mock('@op/logging/client', () => ({ logger: { error: vi.fn() } }));

const PROPOSAL = { id: 'proposal-1' };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('usePrintProposalsRun', () => {
  it('cannot start while the scope is over the limit', () => {
    const { getPrint } = renderPrint({ isOverLimit: true });

    expect(getPrint().run).toMatchObject({ status: 'idle', start: undefined });
  });

  it('loads the picked proposals, stays busy through the print, and drops them when the print dialog closes', async () => {
    fetchProposals.mockResolvedValue({ items: [PROPOSAL], next: null });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { getPrint } = renderPrint({
      scope: { type: 'proposals', proposalIds: ['proposal-1'] },
    });

    act(() => startPrint(getPrint().run));

    expect(getPrint().run.status).toBe('running');
    expect(fetchProposals).toHaveBeenCalledWith({
      processInstanceId: 'instance-1',
      scope: { type: 'proposals', proposalIds: ['proposal-1'] },
      limit: PDF_EXPORT_MAX_PROPOSALS,
    });
    await waitFor(() => expect(getPrint().proposals).toEqual([PROPOSAL]));

    act(() => getPrint().handlePrintReady());

    expect(print).toHaveBeenCalledOnce();
    expect(getPrint().run.status).toBe('running');

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });

    expect(getPrint().proposals).toBeNull();
    expect(getPrint().run.status).toBe('idle');
  });

  it('prints nothing when the server holds more proposals than one page', async () => {
    fetchProposals.mockResolvedValue({ items: [PROPOSAL], next: 'cursor' });
    const { getPrint } = renderPrint({});

    act(() => startPrint(getPrint().run));

    await waitFor(() => expect(getPrint().run.status).toBe('idle'));
    expect(getPrint().proposals).toBeNull();
    expect(toastError).toHaveBeenCalledOnce();
  });

  it('reports proposals that cannot be laid out and drops them', async () => {
    fetchProposals.mockResolvedValue({ items: [PROPOSAL], next: null });
    const { getPrint } = renderPrint({});

    act(() => startPrint(getPrint().run));
    await waitFor(() => expect(getPrint().proposals).toEqual([PROPOSAL]));

    act(() => getPrint().handlePrintError(new Error('render failed')));

    expect(getPrint().proposals).toBeNull();
    expect(getPrint().run.status).toBe('idle');
    expect(toastError).toHaveBeenCalledWith(
      en.decisions.proposals.exportPrintError,
    );
  });

  it('reports a failed load and returns to idle', async () => {
    fetchProposals.mockRejectedValue(new Error('offline'));
    const { getPrint } = renderPrint({});

    act(() => startPrint(getPrint().run));

    await waitFor(() => expect(getPrint().run.status).toBe('idle'));
    expect(toastError).toHaveBeenCalledWith(
      en.decisions.proposals.exportPrintError,
    );
  });
});

const pickedIds = (count: number) =>
  new Set(Array.from({ length: count }, (_, index) => `proposal-${index}`));

describe('isOverPdfExportLimit', () => {
  it.each([
    { proposalCount: PDF_EXPORT_MAX_PROPOSALS, isOver: false },
    { proposalCount: PDF_EXPORT_MAX_PROPOSALS + 1, isOver: true },
    { proposalCount: undefined, isOver: false },
  ])(
    'is $isOver for every proposal in a phase of $proposalCount',
    ({ proposalCount, isOver }) => {
      expect(
        isOverPdfExportLimit({
          proposalScope: { choice: 'all', pickedIds: new Set() },
          proposalCount,
        }),
      ).toBe(isOver);
    },
  );

  it.each([
    { pickedCount: PDF_EXPORT_MAX_PROPOSALS, isOver: false },
    { pickedCount: PDF_EXPORT_MAX_PROPOSALS + 1, isOver: true },
  ])(
    'is $isOver for $pickedCount picked proposals, whatever the phase holds',
    ({ pickedCount, isOver }) => {
      expect(
        isOverPdfExportLimit({
          proposalScope: {
            choice: 'selected',
            pickedIds: pickedIds(pickedCount),
          },
          proposalCount: PDF_EXPORT_MAX_PROPOSALS * 5,
        }),
      ).toBe(isOver);
    },
  );
});

function renderPrint({
  scope = { type: 'process' },
  isOverLimit = false,
}: {
  scope?: ExportProposalsRunInput['scope'];
  isOverLimit?: boolean;
}) {
  const { result } = renderHook(
    () =>
      usePrintProposalsRun({
        processInstanceId: 'instance-1',
        scope,
        isOverLimit,
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale="en" messages={en}>
          {children}
        </NextIntlClientProvider>
      ),
    },
  );

  return { getPrint: () => result.current };
}

function startPrint(run: ReturnType<typeof usePrintProposalsRun>['run']) {
  if (run.status !== 'idle' || !run.start) {
    throw new Error(`Expected a run that can start, got ${run.status}`);
  }
  run.start();
}
