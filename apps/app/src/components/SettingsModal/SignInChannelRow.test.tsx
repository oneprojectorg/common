// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { SignInChannelRow } from './SignInChannelRow';
import type {
  RequestChannelCodeResult,
  VerifyChannelCodeResult,
} from './useSignInChannels';

const needsOtp: RequestChannelCodeResult = { ok: true, needsOtp: true };
const verified: VerifyChannelCodeResult = {
  ok: true,
  pendingOtherEmailCode: false,
};

const renderRow = ({
  value = null,
  otherValue = '+1-500-555-0100',
  onRequestCode = vi.fn(async () => needsOtp),
  onVerifyCode = vi.fn(async () => verified),
  onRemove,
}: {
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
        channel="email"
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
      async (): Promise<RequestChannelCodeResult> => ({ ok: false }),
    );
    const { user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(await screen.findByText(/couldn't send a code/i)).toBeTruthy();
    expect(screen.getByLabelText('Email address')).toBeTruthy();
  });

  it('confirms without a code step when the deployment applied the change on the spot', async () => {
    const onRequestCode = vi.fn(
      async (): Promise<RequestChannelCodeResult> => ({
        ok: true,
        needsOtp: false,
      }),
    );
    const { onVerifyCode, user } = renderRow({ onRequestCode });

    await startAdd(user);

    expect(await screen.findByText('Email address added.')).toBeTruthy();
    expect(onVerifyCode).not.toHaveBeenCalled();
  });

  it('shows the wrong-code copy when the check fails', async () => {
    const onVerifyCode = vi.fn(async (): Promise<VerifyChannelCodeResult> => ({
      ok: false,
      reason: 'wrong_code',
    }));
    const { user } = renderRow({ onVerifyCode });

    await startAdd(user);
    await user.type(screen.getByLabelText(/code we sent to/i), '123456');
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
    await user.type(screen.getByLabelText(/code we sent to/i), '123456');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/code expired/i)).toBeTruthy();
  });

  it('confirms the change after the code checks out', async () => {
    const { onVerifyCode, user } = renderRow();

    await startAdd(user);
    await user.type(screen.getByLabelText(/code we sent to/i), '123456');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Email address added.')).toBeTruthy();
    expect(onVerifyCode).toHaveBeenCalledWith({
      channel: 'email',
      value: 'member@example.test',
      token: '123456',
    });
  });

  it('asks for the current-address code after the first half of the double confirmation', async () => {
    const onVerifyCode = vi.fn(
      async ({ token }: { value: string; token: string }) =>
        token === '111111'
          ? { ok: true as const, pendingOtherEmailCode: true }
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
    await user.type(screen.getByLabelText(/code we sent to/i), '111111');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    const secondLabel = await screen.findByLabelText(/current address/i);
    expect(secondLabel).toBeTruthy();

    await user.type(secondLabel, '222222');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText(/email updated/i)).toBeTruthy();
  });

  it('requests a new code on resend', async () => {
    const { onRequestCode, user } = renderRow();

    await startAdd(user);
    await user.click(
      await screen.findByRole('button', { name: 'Resend code' }),
    );

    expect(onRequestCode).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Code sent again.')).toBeTruthy();
  });

  it('hides Remove when no remove handler is wired', () => {
    renderRow({ value: 'member@example.test' });

    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});
