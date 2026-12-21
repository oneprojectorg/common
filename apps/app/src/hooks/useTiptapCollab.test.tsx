// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../lib/i18n/dictionaries/en.json';
import { type CollabToken, useTiptapCollab } from './useTiptapCollab';

const { constructed, FakeTiptapCollabProvider, FakeHocuspocusProvider } =
  vi.hoisted(() => {
    interface FakeProviderOptions {
      name: string;
      appId?: string;
      url?: string;
      token: () => Promise<string>;
    }

    const constructed: Array<{
      providerClass: 'tiptap' | 'hocuspocus';
      options: FakeProviderOptions;
    }> = [];

    class FakeHocuspocusProvider {
      options: FakeProviderOptions;
      constructor(options: FakeProviderOptions) {
        this.options = options;
        constructed.push({ providerClass: 'hocuspocus', options });
      }
      setAwarenessField() {}
      destroy() {}
    }

    class FakeTiptapCollabProvider {
      options: FakeProviderOptions;
      constructor(options: FakeProviderOptions) {
        this.options = options;
        constructed.push({ providerClass: 'tiptap', options });
      }
      setAwarenessField() {}
      destroy() {}
    }

    return { constructed, FakeTiptapCollabProvider, FakeHocuspocusProvider };
  });

vi.mock('@tiptap-pro/provider', () => ({
  TiptapCollabProvider: FakeTiptapCollabProvider,
}));

vi.mock('hocuspocus-provider-v4', () => ({
  HocuspocusProvider: FakeHocuspocusProvider,
}));

function wrapper({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

function renderCollab(getToken: () => Promise<CollabToken>) {
  return renderHook(
    () => useTiptapCollab({ docId: 'proposal-doc', getToken }),
    {
      wrapper,
    },
  );
}

beforeEach(() => {
  constructed.length = 0;
  vi.stubEnv('NEXT_PUBLIC_TIPTAP_APP_ID', 'tiptap-app');
  vi.stubEnv('NEXT_PUBLIC_HOCUSPOCUS_URL', 'ws://collab.test');
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('useTiptapCollab', () => {
  it('connects a TipTap Cloud document through the TipTap provider only', async () => {
    const getToken = vi.fn(async () => ({
      token: 'tiptap-token',
      backend: 'tiptap' as const,
    }));

    const { result } = renderCollab(getToken);

    await waitFor(() => expect(result.current.provider).not.toBeNull());
    expect(result.current.provider).toBeInstanceOf(FakeTiptapCollabProvider);
    expect(constructed).toEqual([
      {
        providerClass: 'tiptap',
        options: expect.objectContaining({
          name: 'proposal-doc',
          appId: 'tiptap-app',
        }),
      },
    ]);
  });

  it('connects a document of ours through the Hocuspocus provider only', async () => {
    const getToken = vi.fn(async () => ({
      token: 'hocuspocus-token',
      backend: 'hocuspocus' as const,
    }));

    const { result } = renderCollab(getToken);

    await waitFor(() => expect(result.current.provider).not.toBeNull());
    expect(result.current.provider).toBeInstanceOf(FakeHocuspocusProvider);
    expect(constructed).toEqual([
      {
        providerClass: 'hocuspocus',
        options: expect.objectContaining({
          name: 'proposal-doc',
          url: 'ws://collab.test',
        }),
      },
    ]);
  });

  it('hands the first token to the first connect and fetches a fresh one after', async () => {
    const getToken = vi
      .fn<() => Promise<CollabToken>>()
      .mockResolvedValueOnce({ token: 'first', backend: 'hocuspocus' })
      .mockResolvedValueOnce({ token: 'second', backend: 'hocuspocus' });

    const { result } = renderCollab(getToken);

    await waitFor(() => expect(result.current.provider).not.toBeNull());
    const providerToken = constructed[0]?.options.token;
    if (!providerToken) {
      throw new Error('No provider was constructed');
    }

    await expect(providerToken()).resolves.toBe('first');
    expect(getToken).toHaveBeenCalledTimes(1);

    await expect(providerToken()).resolves.toBe('second');
    expect(getToken).toHaveBeenCalledTimes(2);
  });
});
