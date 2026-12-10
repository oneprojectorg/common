// @vitest-environment jsdom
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

const { account, capture, flags, markSeen, push, user, utils } = vi.hoisted(
  () => {
    // What the server holds for the signed-in account.
    const account = { hasSeen: false };
    const markSeen = vi.fn(async () => {
      account.hasSeen = true;

      return { seen: true };
    });

    return {
      account,
      capture: vi.fn(),
      flags: new Map<string, boolean>(),
      markSeen,
      push: vi.fn(),
      user: {
        current: {
          authUserId: 'auth-1',
          isAnonymous: false,
          tosAcceptedOn: '2026-08-01T00:00:00.000Z',
          privacyAcceptedOn: '2026-08-01T00:00:00.000Z',
        },
      },
      // One object across renders, as the real hook returns.
      utils: {
        client: {
          notifications: {
            processAnnouncementSeen: {
              query: vi.fn(async () => ({ seen: account.hasSeen })),
            },
            markProcessAnnouncementSeen: { mutate: markSeen },
          },
        },
      },
    };
  },
);

vi.mock('@op/api/client', () => ({
  trpc: { useUtils: () => utils },
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => flags.get(key) ?? false,
}));

vi.mock('@/utils/UserProvider', () => ({
  useMaybeUser: () => user.current,
}));

vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture }),
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en',
}));

// The carousel watches which slides are in view, which jsdom has no layout
// for. Stubbed here and not for every test: `next/link` starts observing too
// once the global exists.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const COOKIE = 'seen-process-announcement-auth-1';
const OTHER_ACCOUNT_COOKIE = 'seen-process-announcement-auth-2';

const renderAnnouncement = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProcessAnnouncement />
    </NextIntlClientProvider>,
  );

const introHeading = 'Run your whole decision process in one place';

describe('ProcessAnnouncement', () => {
  // The dialog loads lazily. Loaded ahead, so the first test that opens it
  // does not spend its wait on the import when the whole suite is running.
  beforeAll(async () => {
    await import('./ProcessAnnouncementDialog');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    account.hasSeen = false;
    flags.set('new_process_admin_enabled', true);
    document.cookie = `${COOKIE}=; max-age=0; path=/`;
    document.cookie = `${OTHER_ACCOUNT_COOKIE}=; max-age=0; path=/`;
    sessionStorage.clear();
  });

  afterEach(cleanup);

  const dismiss = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
  };

  it('opens for a member with the wizard, and records it on the account once dismissed', async () => {
    renderAnnouncement();

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading', { name: introHeading })).toBeTruthy();
    expect(capture).toHaveBeenCalledWith('process_announcement_shown');
    expect(markSeen).not.toHaveBeenCalled();
    expect(document.cookie).not.toContain(`${COOKIE}=`);

    await dismiss();

    await waitFor(() => expect(document.cookie).toContain(`${COOKIE}=1`));
    expect(markSeen).toHaveBeenCalledTimes(1);

    cleanup();
    renderAnnouncement();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(capture).toHaveBeenCalledTimes(1);
    // The cookie answered, so the second visit did not ask.
    expect(
      utils.client.notifications.processAnnouncementSeen.query,
    ).toHaveBeenCalledTimes(1);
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

  it('stays dismissed for a browser that keeps no cookies', async () => {
    renderAnnouncement();
    await dismiss();
    await waitFor(() => expect(markSeen).toHaveBeenCalledTimes(1));

    // A private window on the next visit: the cookie is gone.
    cleanup();
    document.cookie = `${COOKIE}=; max-age=0; path=/`;
    renderAnnouncement();

    await waitFor(() => expect(document.cookie).toContain(`${COOKIE}=1`));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markSeen).toHaveBeenCalledTimes(1);
  });

  it('stays closed for an account that met it on another device', async () => {
    account.hasSeen = true;
    renderAnnouncement();

    await waitFor(() => expect(document.cookie).toContain(`${COOKIE}=1`));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markSeen).not.toHaveBeenCalled();
  });

  it('leaves the browser to ask again when the account cannot record the dismissal', async () => {
    markSeen.mockRejectedValueOnce(new Error('offline'));
    renderAnnouncement();
    await dismiss();

    await waitFor(() => expect(markSeen).toHaveBeenCalledTimes(1));
    expect(document.cookie).not.toContain(`${COOKIE}=`);
  });

  it('stays closed on the welcome visit, even once the welcome is dismissed', () => {
    flags.set('new_process_admin_enabled', false);
    window.history.replaceState(null, '', '/?new=1');
    const { rerender } = renderAnnouncement();

    // The welcome modal closes and takes `?new=` away; the flags load after.
    window.history.replaceState(null, '', '/');
    flags.set('new_process_admin_enabled', true);
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <ProcessAnnouncement />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.cookie).not.toContain(`${COOKIE}=`);
  });

  it('stays closed without the wizard flag', () => {
    flags.set('new_process_admin_enabled', false);
    renderAnnouncement();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.cookie).not.toContain(COOKIE);
  });

  it('opens for an account whose browser remembers only another account', async () => {
    document.cookie = `${OTHER_ACCOUNT_COOKIE}=1; path=/`;
    renderAnnouncement();

    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('stays closed when it cannot ask the account', async () => {
    utils.client.notifications.processAnnouncementSeen.query.mockRejectedValueOnce(
      new Error('offline'),
    );
    renderAnnouncement();

    await waitFor(() =>
      expect(
        utils.client.notifications.processAnnouncementSeen.query,
      ).toHaveBeenCalledTimes(1),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the wizard past its intro from Try it out', async () => {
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
    expect(sessionStorage.getItem('create-process-wizard-origin')).toBe('/');
    // Left for the wizard's arrival to take away, so the page underneath
    // never shows in between.
    expect(screen.queryByRole('dialog')).not.toBeNull();
  });
});
