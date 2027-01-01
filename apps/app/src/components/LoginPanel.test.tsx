// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../lib/i18n/dictionaries/en.json';
import { LoginPanel } from './LoginPanel';

const signInWithOAuth = vi.fn();
let search = '';

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSearchParams: () => new URLSearchParams(search),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@op/supabase/client', () => ({
  createSBBrowserClient: () => ({ auth: { signInWithOAuth } }),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    account: {
      login: {
        useQuery: () => ({ error: null, isError: false, refetch: vi.fn() }),
      },
    },
  },
}));

vi.mock('@op/hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMount: () => ({ mounted: true }),
  useAuthUser: () => ({
    data: undefined,
    refetch: vi.fn(),
    isFetching: false,
  }),
}));

vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => false }));

vi.mock('@/hooks/usePhoneLoginFlow', () => ({
  usePhoneLoginFlow: () => ({
    error: undefined,
    codeError: undefined,
    clearCodeError: vi.fn(),
    isValid: false,
    isLoading: false,
    isSending: false,
    isVerifying: false,
    codeSent: false,
    requestCode: vi.fn(),
    resend: vi.fn(),
    changeNumber: vi.fn(),
    submitCode: vi.fn(),
  }),
}));

vi.mock('@/components/WaitlistSignup', () => ({
  WaitlistSignup: () => null,
}));

const renderPanel = (params: string) => {
  search = params;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LoginPanel />
    </NextIntlClientProvider>,
  );
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('LoginPanel', () => {
  it('given a Google account that already has an account, then it says so above the sign-in controls and Google keeps the redirect', async () => {
    const user = userEvent.setup();
    renderPanel(
      `error=account_exists&redirect=${encodeURIComponent('/en/decisions/d?enrol=1')}`,
    );

    expect(
      screen.getByText(messages.auth.googleAccountExistsError),
    ).toBeTruthy();
    expect(screen.queryByText(messages.auth.backToHomeAction)).toBeNull();

    await user.click(
      screen.getByRole('button', { name: messages.auth.googleSignInAction }),
    );

    expect(signInWithOAuth).toHaveBeenCalledTimes(1);
    const redirectTo = new URL(
      signInWithOAuth.mock.calls[0]![0].options.redirectTo,
    );
    expect(redirectTo.searchParams.get('redirect')).toBe(
      '/en/decisions/d?enrol=1',
    );
  });

  it('given a failed Google link, then the panel shows the translated sign-in error', () => {
    renderPanel('error=link_failed');

    expect(screen.getByText(messages.auth.signInError)).toBeTruthy();
    expect(screen.queryByText('link_failed')).toBeNull();
  });

  it('given any other sign-in error, then the panel shows the error state', () => {
    renderPanel('error=Something%20went%20wrong');

    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText(messages.auth.backToHomeAction)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: messages.auth.googleSignInAction }),
    ).toBeNull();
  });
});
