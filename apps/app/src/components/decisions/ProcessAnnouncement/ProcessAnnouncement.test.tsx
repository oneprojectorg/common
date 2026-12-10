// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProcessAnnouncement } from '.';

const { capture, flags, push, user } = vi.hoisted(() => ({
  capture: vi.fn(),
  flags: new Map<string, boolean>(),
  push: vi.fn(),
  user: {
    current: {
      isAnonymous: false,
      tosAcceptedOn: '2026-08-01T00:00:00.000Z',
      privacyAcceptedOn: '2026-08-01T00:00:00.000Z',
    },
  },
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

const COOKIE = 'seen-process-announcement';

const renderAnnouncement = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProcessAnnouncement />
    </NextIntlClientProvider>,
  );

const introHeading = 'Run your whole decision process in one place';

describe('ProcessAnnouncement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flags.set('new_process_admin_enabled', true);
    document.cookie = `${COOKIE}=; max-age=0; path=/`;
    document.cookie = 'visited-create-process-wizard=; max-age=0; path=/';
    sessionStorage.clear();
  });

  afterEach(cleanup);

  it('opens once for a member with the wizard, and marks itself seen', async () => {
    renderAnnouncement();

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading', { name: introHeading })).toBeTruthy();
    expect(document.cookie).toContain(`${COOKIE}=1`);
    expect(capture).toHaveBeenCalledWith('process_announcement_shown');

    cleanup();
    renderAnnouncement();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(capture).toHaveBeenCalledTimes(1);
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

  it('stays closed for someone who has already opened the wizard', () => {
    document.cookie = 'visited-create-process-wizard=1; path=/';
    renderAnnouncement();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.cookie).not.toContain(`${COOKIE}=`);
  });

  it('stays closed when the browser refuses the cookie', () => {
    const cookie = vi.spyOn(document, 'cookie', 'get').mockReturnValue('');
    renderAnnouncement();

    expect(screen.queryByRole('dialog')).toBeNull();
    cookie.mockRestore();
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
