// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../lib/i18n/dictionaries/en.json';
import { ForbiddenContent } from './ForbiddenContent';

const state = vi.hoisted(() => {
  const value: {
    user: { isAnonymous: boolean } | undefined;
    search: string;
  } = { user: undefined, search: '' };
  return value;
});

vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({ user: state.user }),
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  useParams: () => ({ slug: 'participatory-budget' }),
  usePathname: () => '/en/decisions/participatory-budget/proposal/p1',
  useSearchParams: () => new URLSearchParams(state.search),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    account: {
      listUserInvites: { useSuspenseQuery: () => [[]] },
    },
    profile: {
      acceptInvite: { useMutation: () => ({ isPending: false }) },
      declineInvite: { useMutation: () => ({ isPending: false }) },
    },
  },
}));

vi.mock('@/components/ButtonLink', () => ({
  ButtonLink: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const PATH = '/en/decisions/participatory-budget/proposal/p1';

const renderContent = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ForbiddenContent />
    </NextIntlClientProvider>,
  );

describe('ForbiddenContent', () => {
  beforeEach(() => {
    state.search = '';
  });

  afterEach(cleanup);

  it('sends a signed-out viewer to login with the page and its query string', () => {
    state.user = undefined;
    state.search = 'panel=updates';

    expect(renderContent).toThrow(
      new Error(
        `REDIRECT /login?redirect=${encodeURIComponent(`${PATH}?panel=updates`)}`,
      ),
    );
  });

  it('sends an anonymous viewer to link mode', () => {
    state.user = { isAnonymous: true };

    expect(renderContent).toThrow(
      new Error(`REDIRECT /login?link=1&redirect=${encodeURIComponent(PATH)}`),
    );
  });

  it('shows a signed-in viewer the no-access screen', () => {
    state.user = { isAnonymous: false };

    renderContent();

    expect(
      screen.getByRole('heading', {
        name: "You don't have access to this page",
      }),
    ).toBeTruthy();
  });
});
