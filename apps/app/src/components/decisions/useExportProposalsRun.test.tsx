// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import {
  type ExportProposalsRunInput,
  type ExportProposalsRunState,
  useExportProposalsRun,
} from './useExportProposalsRun';

const EXPORT_ID = '55555555-5555-4555-8555-555555555555';

const { mutate, statusRead, toastError } = vi.hoisted(() => {
  const read: { error: Error | null } = { error: null };
  return { mutate: vi.fn(), statusRead: read, toastError: vi.fn() };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      export: {
        useMutation: ({
          onSuccess,
        }: {
          onSuccess: (data: { exportId: string }) => void;
        }) => ({
          isPending: false,
          mutate: (variables: unknown) => {
            mutate(variables);
            onSuccess({ exportId: EXPORT_ID });
          },
        }),
      },
      getExportStatus: {
        useQuery: (
          _input: { exportId: string },
          { enabled }: { enabled: boolean },
        ) => {
          if (enabled && statusRead.error) {
            return {
              data: undefined,
              error: statusRead.error,
              refetch: vi.fn(),
              isFetching: false,
            };
          }
          return {
            data: enabled
              ? {
                  status: 'completed',
                  signedUrl: 'https://files.example.test/export.csv',
                  fileName: 'export.csv',
                }
              : undefined,
            error: null,
            refetch: vi.fn(),
            isFetching: false,
          };
        },
      },
    },
  },
}));
vi.mock('@op/sense/Toast', () => ({ toast: { error: toastError } }));
vi.mock('@op/logging/client', () => ({ logger: { error: vi.fn() } }));

const reviewsInput: ExportProposalsRunInput = {
  proposalFields: ['title'],
  includeReviews: true,
};

const renderRun = () => {
  const { result, rerender } = renderHook(
    ({ input }: { input: ExportProposalsRunInput }) =>
      useExportProposalsRun({ processInstanceId: 'instance-1', input }),
    {
      initialProps: { input: reviewsInput },
      wrapper: ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale="en" messages={en}>
          {children}
        </NextIntlClientProvider>
      ),
    },
  );

  return {
    getRun: () => result.current,
    rerenderWith: (input: ExportProposalsRunInput) => rerender({ input }),
  };
};

const startRun = (run: ExportProposalsRunState) => {
  if (run.status !== 'idle') {
    throw new Error(`Expected an idle run, got ${run.status}`);
  }
  act(() => run.start());
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  statusRead.error = null;
});

describe('useExportProposalsRun', () => {
  it('starts the run with its input and keeps the completed run while the input stays the same', () => {
    const { getRun, rerenderWith } = renderRun();

    startRun(getRun());
    rerenderWith({ proposalFields: ['title'], includeReviews: true });

    expect(mutate).toHaveBeenCalledWith({
      processInstanceId: 'instance-1',
      format: 'csv',
      ...reviewsInput,
    });
    expect(getRun().status).toBe('completed');
  });

  it('starts the run with the picked proposal ids', () => {
    const { getRun, rerenderWith } = renderRun();
    rerenderWith({ ...reviewsInput, proposalIds: ['water', 'bikes'] });

    startRun(getRun());

    expect(mutate).toHaveBeenCalledWith({
      processInstanceId: 'instance-1',
      format: 'csv',
      ...reviewsInput,
      proposalIds: ['water', 'bikes'],
    });
  });

  it('goes back to idle when the input changes after the run completed', () => {
    const { getRun, rerenderWith } = renderRun();

    startRun(getRun());
    expect(getRun().status).toBe('completed');

    rerenderWith({ proposalFields: ['title'], reviewFields: [] });

    expect(getRun().status).toBe('idle');
  });

  it('reports an unreadable run once when the status read fails and returns to idle on retry', () => {
    statusRead.error = new Error('Status read failed');
    const { getRun } = renderRun();

    startRun(getRun());

    const run = getRun();
    if (run.status !== 'unreadable') {
      throw new Error(`Expected an unreadable run, got ${run.status}`);
    }
    expect(toastError).toHaveBeenCalledOnce();
    expect(toastError).toHaveBeenCalledWith(
      en.decisions.proposals.exportStatusError,
    );

    act(() => run.retry());

    expect(getRun().status).toBe('idle');
  });
});
