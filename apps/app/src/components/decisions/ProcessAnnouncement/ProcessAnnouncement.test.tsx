// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProcessAnnouncement } from '.';

const { account, askSeen, capture, flags, markSeen, push, user } = vi.hoisted(
  () => {
    // What the server holds for the signed-in account.
    const account = { hasSeen: false };

    return {
      account,
      askSeen: vi.fn(async () => ({ seen: account.hasSeen })),
      capture: vi.fn(),
      flags: new Map<string, boolean>(),
      markSeen: vi.fn(async () => {
        account.hasSeen = true;

        return { seen: true };
      }),
      push: vi.fn(),
      user: {
        current: {
          isAnonymous: false,
          tosAcceptedOn: '2026-08-01T00:00:00.000Z',
          privacyAcceptedOn: '2026-08-01T00:00:00.000Z',
        },
      },
    };
  },
);

const SEEN_QUERY_KEY = ['processAnnouncementSeen'];

vi.mock('@op/api/client', async () => {
  const { useMutation, useQuery } = await import('@tanstack/react-query');

  return {
    trpc: {
      notifications: {
        processAnnouncementSeen: {
          useQuery: (_input: undefined, options: { enabled: boolean }) =>
            useQuery({
              queryKey: SEEN_QUERY_KEY,
              queryFn: askSeen,
              retry: false,
              ...options,
            }),
        },
        markProcessAnnouncementSeen: {
          useMutation: (options: { onError: (error: Error) => void }) =>
            useMutation({ mutationFn: markSeen, ...options }),
        },
      },
    },
  };
});

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => flags.get(key) ?? false,
}));

vi.mock('@/utils/UserProvider', () => ({
  useMaybeUser: () => user.current,
}));

vi.mock('posthog-js/react', () => {
  // One object across renders, as the real hook returns.
  const posthog = { capture };

  return { usePostHog: () => posthog };
});

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en',
}));

// For the carousel. Stubbed here only: `next/link` uses it too once it exists.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const ACCEPTED = '2026-08-01T00:00:00.000Z';
const BEFORE_POLICY_UPDATE = '2026-01-01T00:00:00.000Z';

const announcement = (queryClient: QueryClient) => (
  <QueryClientProvider client={queryClient}>
    <NextIntlClientProvider locale="en" messages={en}>
      <ProcessAnnouncement />
    </NextIntlClientProvider>
  </QueryClientProvider>
);

// A new client each time: a page load.
const renderAnnouncement = (queryClient = new QueryClient()) => ({
  queryClient,
  ...render(announcement(queryClient)),
});

const introHeading = 'Run your whole decision process in one place';

describe('ProcessAnnouncement', () => {
  // Preloaded so the first test doesn't wait on the lazy import.
  beforeAll(async () => {
    await import('./ProcessAnnouncementDialog');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    account.hasSeen = false;
    user.current = { ...user.current, tosAcceptedOn: ACCEPTED };
    flags.set('release-announce', true);
    sessionStorage.clear();
  });

  afterEach(cleanup);

  const dismiss = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
  };

  it('opens for a member with the flag, and records it on the account once dismissed', async () => {
    renderAnnouncement();

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading', { name: introHeading })).toBeTruthy();
    expect(capture).toHaveBeenCalledWith('process_announcement_shown');
    expect(markSeen).not.toHaveBeenCalled();

    await dismiss();

    await waitFor(() => expect(markSeen).toHaveBeenCalledTimes(1));
    expect(capture).toHaveBeenCalledWith('process_announcement_dismissed');

    cleanup();
    renderAnnouncement();

    await waitFor(() => expect(askSeen).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it('comes back on the next visit when it was never dismissed', async () => {
    renderAnnouncement();
    expect(await screen.findByRole('dialog')).toBeTruthy();

    // A reload mid-way.
    cleanup();
    renderAnnouncement();

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(markSeen).not.toHaveBeenCalled();
  });

  it('stays closed for an account that already met it', async () => {
    account.hasSeen = true;
    renderAnnouncement();

    await waitFor(() => expect(askSeen).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not open on an answer cached before the account met it', async () => {
    account.hasSeen = true;
    const queryClient = new QueryClient();
    queryClient.setQueryData(
      SEEN_QUERY_KEY,
      { seen: false },
      { updatedAt: Date.now() - 60_000 },
    );
    renderAnnouncement(queryClient);

    await waitFor(() => expect(askSeen).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(capture).not.toHaveBeenCalled();
  });

  it('stays closed on the welcome visit, even once the welcome is dismissed', () => {
    flags.set('release-announce', false);
    window.history.replaceState(null, '', '/?new=1');
    const { queryClient, rerender } = renderAnnouncement();

    // The welcome modal closes and takes `?new=` away; the flags load after.
    window.history.replaceState(null, '', '/');
    flags.set('release-announce', true);
    rerender(announcement(queryClient));

    expect(askSeen).not.toHaveBeenCalled();
  });

  it('stays closed on the visit that met the policy gate, even once accepted', () => {
    user.current = { ...user.current, tosAcceptedOn: BEFORE_POLICY_UPDATE };
    const { queryClient, rerender } = renderAnnouncement();

    // Accepting refetches the account.
    user.current = { ...user.current, tosAcceptedOn: ACCEPTED };
    rerender(announcement(queryClient));

    expect(askSeen).not.toHaveBeenCalled();
  });

  it('stays closed when it cannot ask the account', async () => {
    askSeen.mockRejectedValueOnce(new Error('offline'));
    renderAnnouncement();

    await waitFor(() => expect(askSeen).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the wizard past its intro from Try it out, and records it', async () => {
    const userEvents = userEvent.setup();
    renderAnnouncement();

    await userEvents.click(
      await screen.findByRole('button', { name: /See what you can do/ }),
    );
    for (let i = 0; i < 4; i += 1) {
      await userEvents.click(screen.getByRole('button', { name: 'Next' }));
    }
    await act(async () => {
      await userEvents.click(
        screen.getByRole('button', { name: 'Try it out' }),
      );
    });

    expect(push).toHaveBeenCalledWith('/en/decisions/new?start=type');
    expect(capture).toHaveBeenCalledWith('process_announcement_wizard_opened');
    expect(markSeen).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('create-process-wizard-origin')).toBe('/');
    // Left for the wizard's arrival to take away, so the page underneath
    // never shows in between.
    expect(screen.queryByRole('dialog')).not.toBeNull();
  });

  it('records when the demo video button is clicked', async () => {
    const userEvents = userEvent.setup();
    renderAnnouncement();

    await userEvents.click(
      await screen.findByRole('button', { name: /See what you can do/ }),
    );
    for (let i = 0; i < 4; i += 1) {
      await userEvents.click(screen.getByRole('button', { name: 'Next' }));
    }
    await userEvents.click(
      screen.getByRole('link', { name: /Watch the demo/ }),
    );

    expect(capture).toHaveBeenCalledWith('process_announcement_demo_clicked');
  });

  it('records when the support link is clicked', async () => {
    const userEvents = userEvent.setup();
    renderAnnouncement();

    await userEvents.click(
      await screen.findByRole('button', { name: /See what you can do/ }),
    );
    for (let i = 0; i < 4; i += 1) {
      await userEvents.click(screen.getByRole('button', { name: 'Next' }));
    }
    await userEvents.click(
      screen.getByRole('link', { name: /View support materials/ }),
    );

    expect(capture).toHaveBeenCalledWith(
      'process_announcement_support_clicked',
    );
  });

  it('records when the modal is dismissed', async () => {
    renderAnnouncement();

    expect(await screen.findByRole('dialog')).toBeTruthy();

    await dismiss();

    expect(capture).toHaveBeenCalledWith('process_announcement_dismissed');
    await waitFor(() => expect(markSeen).toHaveBeenCalledTimes(1));
  });
});
