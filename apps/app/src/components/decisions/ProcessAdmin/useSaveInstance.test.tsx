// @vitest-environment jsdom

import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { useSaveInstance } from './useSaveInstance';

interface SaveError {
  data?: { httpStatus: number };
}

interface Hook {
  retry?: (failureCount: number, error: SaveError) => boolean;
}

const { captured } = vi.hoisted(() => {
  const captured: { hook: Hook } = { hook: {} };
  return { captured };
});

vi.mock('@op/api/client', () => ({
  isTRPCClientError: () => true,
  trpc: {
    useUtils: () => ({}),
    decision: {
      updateDecisionInstance: {
        useMutation: (hook: Hook) => {
          captured.hook = hook;
          return {};
        },
      },
    },
  },
}));
vi.mock('@op/sense/Toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={en}>
    {children}
  </NextIntlClientProvider>
);

const retries = (failureCount: number, error: SaveError) =>
  captured.hook.retry?.(failureCount, error) ?? false;

describe('useSaveInstance', () => {
  it('retries a save with no answer or a server error three times when asked to', () => {
    renderHook(() => useSaveInstance('fund', { retryFailures: true }), {
      wrapper,
    });

    expect(retries(0, {})).toBe(true);
    expect(retries(2, { data: { httpStatus: 503 } })).toBe(true);
    expect(retries(3, {})).toBe(false);
  });

  it('does not retry a save the server refused', () => {
    renderHook(() => useSaveInstance('fund', { retryFailures: true }), {
      wrapper,
    });

    expect(retries(0, { data: { httpStatus: 400 } })).toBe(false);
    expect(retries(0, { data: { httpStatus: 403 } })).toBe(false);
  });

  it('does not retry by default, so a publish is never sent twice', () => {
    renderHook(() => useSaveInstance('fund'), { wrapper });

    expect(retries(0, {})).toBe(false);
  });
});
