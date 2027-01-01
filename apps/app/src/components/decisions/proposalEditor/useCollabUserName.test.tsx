// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { useCollabUserName } from './useCollabUserName';

type Visibility = { isAnonymous: boolean; participantNumber: number | null };
type QueryState = { data: Visibility | undefined };

const { visibility } = vi.hoisted(() => {
  const current: QueryState = {
    data: { isAnonymous: false, participantNumber: null },
  };
  return { visibility: { current } };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getMyProcessVisibility: {
        useQuery: () => visibility.current,
      },
    },
  },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={en}>
    {children}
  </NextIntlClientProvider>
);

describe('useCollabUserName', () => {
  it('names an anonymous participant by their participant number', () => {
    visibility.current = {
      data: { isAnonymous: true, participantNumber: 4821 },
    };

    const { result } = renderHook(
      () =>
        useCollabUserName({
          processInstanceId: 'instance-1',
          profileName: 'Ada Lovelace',
        }),
      { wrapper },
    );

    expect(result.current).toBe('Participant 4821');
  });

  it('keeps the profile name for a participant who shows their name', () => {
    visibility.current = {
      data: { isAnonymous: false, participantNumber: null },
    };

    const { result } = renderHook(
      () =>
        useCollabUserName({
          processInstanceId: 'instance-1',
          profileName: 'Ada Lovelace',
        }),
      { wrapper },
    );

    expect(result.current).toBe('Ada Lovelace');
  });

  it('broadcasts no real name until the visibility has loaded', () => {
    visibility.current = { data: undefined };

    const { result } = renderHook(
      () =>
        useCollabUserName({
          processInstanceId: 'instance-1',
          profileName: 'Ada Lovelace',
        }),
      { wrapper },
    );

    expect(result.current).toBe('Anonymous');
  });
});
