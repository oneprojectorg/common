// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { SignInChannelRow } from './SignInChannelRow';
import type {
  RequestChannelCodeResult,
  VerifyChannelCodeResult,
} from './useSignInChannels';

const needsOtp: RequestChannelCodeResult = {
  ok: true,
  needsOtp: true,
  refreshed: true,
};
const verified: VerifyChannelCodeResult = {
  ok: true,
  pendingOtherEmailCode: false,
  refreshed: true,
};

const renderRow = ({
  channel = 'email',
  value = null,
  otherValue = '+1-500-555-0100',
  onRequestCode = vi.fn(async () => needsOtp),
  onVerifyCode = vi.fn(async () => verified),
  onRemove,
}: {
  channel?: 'email' | 'phone';
  value?: string | null;
  otherValue?: string | null;
  onRequestCode?: (params: {
    channel: 'email' | 'phone';
    value: string;
  }) => Promise<RequestChannelCodeResult>;
  onVerifyCode?: (params: {
    channel: 'email' | 'phone';
    value: string;
    token: string;
  }) => Promise<VerifyChannelCodeResult>;
  onRemove?: () => void;
} = {}) => {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SignInChannelRow
        channel={channel}
        value={value}
        otherValue={otherValue}
        onRequestCode={onRequestCode}
        onVerifyCode={onVerifyCode}
        onRemove={onRemove}
      />
    </NextIntlClientProvider>,
  );
  return { onRequestCode, onVerifyCode, user: userEvent.setup() };
};

const startAdd = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Add' }));
  await user.type(
    screen.getByLabelText('Email address'),
    'member@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Send code' }));
};

afterEach(cleanup);

describe('SignInChannelRow', () => {
  it('asks for a code and moves to the code step when the request succeeds', async () => {
    const { onRequestCode, user } = renderRow();

    await startAdd(user);

    expect(onRequestCode).toHaveBeenCalledWith({
      channel: 'email',
      value: 'member@example.test',
    });
    expect(await screen.findByLabelText(/code we sent to/i)).toBeTruthy();
  });

  it('stays on the entry step and shows the send failure when the request fails', async () => {
    const onRequestCode = vi.fn(
      async (): Promise<RequestChannelCodeResult> => ({
        ok: false,
        reason: 'unknown',
      }),
    );
    const { user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(await screen.findByText(/couldn't send a code/i)).toBeTruthy();
    expect(screen.getByLabelText('Email address')).toBeTruthy();
  });

  it('shows the in-use copy when the address belongs to another account', async () => {
    const onRequestCode = vi.fn(
      async (): Promise<RequestChannelCodeResult> => ({
        ok: false,
        reason: 'inUse',
      }),
    );
    const { user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(
      await screen.findByText(/already belongs to another account/i),
    ).toBeTruthy();
    expect(screen.getByLabelText('Email address')).toBeTruthy();
  });

  it('asks to wait when the send is refused for timing', async () => {
    const onRequestCode = vi.fn(
      async (): Promise<RequestChannelCodeResult> => ({
        ok: false,
        reason: 'rateLimited',
        retryAfterSeconds: 9,
      }),
    );
    const { user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(await screen.findByText(/too many requests/i)).toBeTruthy();
    expect(screen.getByLabelText('Email address')).toBeTruthy();
  });

  it('says to try later when the send cap is hit', async () => {
    const onRequestCode = vi.fn(
      async (): Promise<RequestChannelCodeResult> => ({
        ok: false,
        reason: 'rateLimited',
      }),
    );
    const { user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(
      await screen.findByText(/can't send more codes right now/i),
    ).toBeTruthy();
  });

  it('confirms without a code step when the deployment applied the change on the spot', async () => {
    const onRequestCode = vi.fn(
      async (): Promise<RequestChannelCodeResult> => ({
        ok: true,
        needsOtp: false,
        refreshed: true,
      }),
    );
    const { onVerifyCode, user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(await screen.findByText('Email address added.')).toBeTruthy();
    expect(onVerifyCode).not.toHaveBeenCalled();
  });

  it('asks for a reload when the change applied but the session refresh failed', async () => {
    const onRequestCode = vi.fn(
      async (): Promise<RequestChannelCodeResult> => ({
        ok: true,
        needsOtp: false,
        refreshed: false,
      }),
    );
    const { user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(await screen.findByText(/reload the page/i)).toBeTruthy();
    expect(screen.queryByText('Email address added.')).toBeNull();
  });

  it('asks for a reload when the code checked out but the session refresh failed', async () => {
    const onVerifyCode = vi.fn(async (): Promise<VerifyChannelCodeResult> => ({
      ok: true,
      pendingOtherEmailCode: false,
      refreshed: false,
    }));
    const { user } = renderRow({ onVerifyCode });

    await startAdd(user);
    await user.type(screen.getByLabelText(/code we sent to/i), '1234567890');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/reload the page/i)).toBeTruthy();
  });

  it('trims the draft before requesting a code', async () => {
    const { onRequestCode, user } = renderRow();

    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(
      screen.getByLabelText('Email address'),
      ' member@example.test ',
    );
    await user.click(screen.getByRole('button', { name: 'Send code' }));

    expect(onRequestCode).toHaveBeenCalledWith({
      channel: 'email',
      value: 'member@example.test',
    });
  });

  it('shows the wrong-code copy when the check fails', async () => {
    const onVerifyCode = vi.fn(async (): Promise<VerifyChannelCodeResult> => ({
      ok: false,
      reason: 'wrong_code',
    }));
    const { user } = renderRow({ onVerifyCode });

    await startAdd(user);
    await user.type(screen.getByLabelText(/code we sent to/i), '1234567890');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/code does not match/i)).toBeTruthy();
  });

  it('shows the expired copy when the code expired', async () => {
    const onVerifyCode = vi.fn(async (): Promise<VerifyChannelCodeResult> => ({
      ok: false,
      reason: 'expired',
    }));
    const { user } = renderRow({ onVerifyCode });

    await startAdd(user);
    await user.type(screen.getByLabelText(/code we sent to/i), '1234567890');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/code expired/i)).toBeTruthy();
  });

  it('confirms the change after the code checks out', async () => {
    const { onVerifyCode, user } = renderRow();

    await startAdd(user);
    await user.type(screen.getByLabelText(/code we sent to/i), '1234567890');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Email address added.')).toBeTruthy();
    expect(onVerifyCode).toHaveBeenCalledWith({
      channel: 'email',
      value: 'member@example.test',
      token: '1234567890',
    });
  });

  it('asks for the current-address code after the first half of the double confirmation', async () => {
    const onVerifyCode = vi.fn(
      async ({ token }: { value: string; token: string }) =>
        token === '1111111111'
          ? { ok: true as const, pendingOtherEmailCode: true, refreshed: true }
          : verified,
    );
    const { user } = renderRow({
      value: 'old@example.test',
      onVerifyCode,
    });

    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.clear(screen.getByLabelText('New email'));
    await user.type(screen.getByLabelText('New email'), 'new@example.test');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await user.type(screen.getByLabelText(/code we sent to/i), '1111111111');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    const secondLabel = await screen.findByLabelText(/current address/i);
    expect(secondLabel).toBeTruthy();

    await user.type(secondLabel, '2222222222');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/email updated/i)).toBeTruthy();
    expect(onVerifyCode).toHaveBeenLastCalledWith({
      channel: 'email',
      value: 'old@example.test',
      token: '2222222222',
    });
  });

  it('hides the resend link while waiting for the current-address code', async () => {
    const onVerifyCode = vi.fn(async (): Promise<VerifyChannelCodeResult> => ({
      ok: true,
      pendingOtherEmailCode: true,
      refreshed: true,
    }));
    const { user } = renderRow({ value: 'old@example.test', onVerifyCode });

    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.clear(screen.getByLabelText('New email'));
    await user.type(screen.getByLabelText('New email'), 'new@example.test');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(
      await screen.findByRole('button', { name: 'Resend code' }),
    ).toBeTruthy();
    await user.type(screen.getByLabelText(/code we sent to/i), '1111111111');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await screen.findByLabelText(/current address/i);
    expect(screen.queryByRole('button', { name: 'Resend code' })).toBeNull();
  });

  it('shows the check-failed copy when a half confirmation arrives without a current address', async () => {
    const onVerifyCode = vi.fn(async (): Promise<VerifyChannelCodeResult> => ({
      ok: true,
      pendingOtherEmailCode: true,
      refreshed: true,
    }));
    const { user } = renderRow({ value: null, onVerifyCode });

    await startAdd(user);
    await user.type(screen.getByLabelText(/code we sent to/i), '1234567890');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/couldn't check the code/i)).toBeTruthy();
    expect(screen.queryByLabelText(/current address/i)).toBeNull();
  });

  it('shows the error on the current-address code without losing the second step', async () => {
    const onVerifyCode = vi.fn(
      async ({ token }: { value: string; token: string }) => {
        if (token === '1111111111') {
          return {
            ok: true as const,
            pendingOtherEmailCode: true,
            refreshed: true,
          };
        }
        return { ok: false as const, reason: 'wrong_code' as const };
      },
    );
    const { user } = renderRow({ value: 'old@example.test', onVerifyCode });

    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.clear(screen.getByLabelText('New email'));
    await user.type(screen.getByLabelText('New email'), 'new@example.test');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    await user.type(screen.getByLabelText(/code we sent to/i), '1111111111');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    const secondLabel = await screen.findByLabelText(/current address/i);
    await user.type(secondLabel, '9999999999');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/code does not match/i)).toBeTruthy();
    expect(screen.getByLabelText(/current address/i)).toBeTruthy();
  });

  it('requests a new code on resend once the countdown ends', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { onRequestCode, user } = renderRow();

    await startAdd(user);
    const resend = await screen.findByRole('button', { name: 'Resend code' });
    expect(resend.textContent).toBe('Resend code in 0:30');

    await user.click(resend);
    expect(onRequestCode).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    await user.click(resend);

    expect(onRequestCode).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Code sent again.')).toBeTruthy();
  });

  it('counts down from the server wait when a resend is refused', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const onRequestCode = vi
      .fn<() => Promise<RequestChannelCodeResult>>()
      .mockResolvedValueOnce(needsOtp)
      .mockResolvedValueOnce({
        ok: false,
        reason: 'rateLimited',
        retryAfterSeconds: 9,
      });
    const { user } = renderRow({ onRequestCode });

    await startAdd(user);
    const resend = await screen.findByRole('button', { name: 'Resend code' });
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    await user.click(resend);

    expect(await screen.findByText(/too many requests/i)).toBeTruthy();
    expect(resend.textContent).toBe('Resend code in 0:09');
  });

  it('confirms a phone code against the formatted number', async () => {
    const { onRequestCode, onVerifyCode, user } = renderRow({
      channel: 'phone',
      otherValue: 'member@example.test',
    });

    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(screen.getByLabelText('Phone number'), '+1 500 555 0123');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(
      (await screen.findByRole('button', { name: 'Resend code' })).textContent,
    ).toBe('Resend code in 1:00');
    await user.type(screen.getByLabelText(/code we texted to/i), '123456');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Phone number added.')).toBeTruthy();
    expect(onRequestCode).toHaveBeenCalledWith({
      channel: 'phone',
      value: '+1-500-555-0123',
    });
    expect(onVerifyCode).toHaveBeenCalledWith({
      channel: 'phone',
      value: '+1-500-555-0123',
      token: '123456',
    });
  });

  it('hides Remove when no remove handler is wired', () => {
    renderRow({ value: 'member@example.test' });

    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('hides Remove when the account has no other channel to keep', () => {
    renderRow({
      value: 'member@example.test',
      otherValue: null,
      onRemove: vi.fn(),
    });

    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('removes the channel after the confirm question when a handler is wired', async () => {
    const onRemove = vi.fn();
    const { user } = renderRow({ value: 'member@example.test', onRemove });

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await user.click(
      screen.getByRole('button', { name: 'Remove email address' }),
    );

    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Email address removed.')).toBeTruthy();
  });
});
