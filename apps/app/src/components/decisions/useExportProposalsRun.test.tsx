// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import {
  type ExportProposalsRunState,
  useExportProposalsRun,
} from './useExportProposalsRun';

const EXPORT_ID = '55555555-5555-4555-8555-555555555555';

const { mutate, statusReadError, toastError } = vi.hoisted(() => ({
  mutate: vi.fn(),
  statusReadError: new Error('Status read failed'),
  toastError: vi.fn(),
}));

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
        ) => ({
          data: undefined,
          error: enabled ? statusReadError : null,
          refetch: vi.fn(),
          isFetching: false,
        }),
      },
    },
  },
}));
vi.mock('@op/sense/Toast', () => ({ toast: { error: toastError } }));
vi.mock('@op/logging/client', () => ({ logger: { error: vi.fn() } }));

const renderRun = () => {
  const { result } = renderHook(
    () => useExportProposalsRun({ processInstanceId: 'instance-1' }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale="en" messages={en}>
          {children}
        </NextIntlClientProvider>
      ),
    },
  );

  return { getRun: () => result.current };
};

const startRun = (run: ExportProposalsRunState) => {
  if (run.status !== 'idle') {
    throw new Error(`Expected an idle run, got ${run.status}`);
  }
  act(() => run.start({ includeReviews: true }));
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useExportProposalsRun', () => {
  it('reports an unreadable run once when the status read fails and returns to idle on retry', () => {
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
