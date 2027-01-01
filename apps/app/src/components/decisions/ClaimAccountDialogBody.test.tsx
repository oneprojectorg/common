// @vitest-environment jsdom
import { Dialog, DialogContent } from '@op/sense/Dialog';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ClaimAccountDialogBody } from './ClaimAccountDialogBody';

const {
  assign,
  completeOnboarding,
  goToOnboarding,
  requestEmailCode,
  linkGoogle,
} = vi.hoisted(() => ({
  assign: vi.fn(),
  completeOnboarding: vi.fn(async () => undefined),
  goToOnboarding: vi.fn(),
  // Confirmations off: no code to enter.
  requestEmailCode: vi.fn(async () => ({ ok: true, needsOtp: false })),
  linkGoogle: vi.fn<
    () => Promise<{ ok: boolean; needsOtp?: boolean; code?: string }>
  >(async () => ({ ok: true, needsOtp: false })),
}));

vi.mock('@/hooks/useClaimAccount', () => ({
  getClaimEmailErrorMessage: () => '',
  getClaimPhoneErrorMessage: () => '',
  getOnboardingPath: (dest: string) => `/en/start?promote=1&redirect=${dest}`,
  goToOnboarding,
  useClaimAccount: () => ({ requestEmailCode, linkGoogle }),
}));
vi.mock('@/hooks/useCompleteOnboarding', () => ({
  useCompleteOnboarding: () => completeOnboarding,
}));
vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => false }));
vi.mock('@op/supabase/client', () => ({ createSBBrowserClient: () => ({}) }));
vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const RETURN_PATH = '/en/decisions/pb/current?enrol=1';

const renderBody = (afterClaim: 'onboarding' | 'return') =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Dialog open>
        <DialogContent showCloseButton={false}>
          <ClaimAccountDialogBody
            returnPath={RETURN_PATH}
            afterClaim={afterClaim}
            title="Welcome"
            description="Register to vote."
            onBrowse={() => undefined}
          />
        </DialogContent>
      </Dialog>
    </NextIntlClientProvider>,
  );

describe('ClaimAccountDialogBody', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom's location cannot be spied on; replace it.
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign },
    });
  });

  afterEach(cleanup);

  it('given a claim that returns to the page, when the voter agrees and is claimed, then the account is completed here and they go straight back', async () => {
    const user = userEvent.setup();
    renderBody('return');

    const send = screen.getByRole('button', { name: 'Email me a code' });
    await user.type(
      screen.getByRole('textbox', { name: 'Email' }),
      'voter@example.com',
    );
    expect(send).toHaveProperty('disabled', true);

    await user.click(screen.getByRole('checkbox', { name: /I agree to the/ }));
    expect(send).toHaveProperty('disabled', false);
    await user.click(send);

    await waitFor(() => expect(assign).toHaveBeenCalledWith(RETURN_PATH));
    expect(completeOnboarding).toHaveBeenCalledTimes(1);
    expect(goToOnboarding).not.toHaveBeenCalled();
  });

  it('given a claim that completes through onboarding, when the voter is claimed, then there is no consent to give and onboarding takes over', async () => {
    const user = userEvent.setup();
    renderBody('onboarding');

    expect(
      screen.queryByRole('checkbox', { name: /I agree to the/ }),
    ).toBeNull();
    await user.type(
      screen.getByRole('textbox', { name: 'Email' }),
      'voter@example.com',
    );
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));

    await waitFor(() =>
      expect(goToOnboarding).toHaveBeenCalledWith(RETURN_PATH),
    );
    expect(completeOnboarding).not.toHaveBeenCalled();
  });

  it('given a claim that returns to the page, when Enter is pressed in the email field before agreeing, then nothing is sent', async () => {
    const user = userEvent.setup();
    renderBody('return');

    await user.type(
      screen.getByRole('textbox', { name: 'Email' }),
      'voter@example.com{Enter}',
    );

    expect(requestEmailCode).not.toHaveBeenCalled();
    expect(completeOnboarding).not.toHaveBeenCalled();
  });

  it('given an uninvited visitor, when they continue with Google, then Google is linked onto their visitor session and they return through onboarding', async () => {
    const user = userEvent.setup();
    renderBody('return');

    await user.click(screen.getByRole('button', { name: /Google/ }));

    expect(linkGoogle).toHaveBeenCalledWith({
      redirect: `/en/start?promote=1&redirect=${RETURN_PATH}`,
      mintAnonSession: true,
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('given Google cannot be linked, when they continue with Google, then they are told and can use their email instead', async () => {
    linkGoogle.mockResolvedValueOnce({ ok: false, code: 'unexpected' });
    const user = userEvent.setup();
    renderBody('return');

    await user.click(screen.getByRole('button', { name: /Google/ }));

    expect(
      await screen.findByText(/couldn't connect your Google account/),
    ).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeTruthy();
  });
});
