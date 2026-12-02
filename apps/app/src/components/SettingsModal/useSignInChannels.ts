'use client';

import {
  type EmailChangeUser,
  type PhoneChangeUser,
  isEmailChangeApplied,
  isPhoneChangeApplied,
} from '@/hooks/channelChangeApplied';
import type { PhoneVerifyFailure } from '@/hooks/phoneAuth/types';
import { toVerifyFailureReason } from '@/hooks/phoneAuth/verifyResult';
import { trpc } from '@op/api/client';
import { normalizePhoneNumber, safeParsePhoneNumber } from '@op/common/client';
import { logger } from '@op/logging/client';
import { createSBBrowserClient } from '@op/supabase/client';
import { useCallback } from 'react';

import type { SignInChannel } from './signInChannels';

export type RequestChannelCodeResult =
  | { ok: true; needsOtp: boolean }
  | { ok: false; reason: 'inUse' | 'unknown' };

export type VerifyChannelCodeResult =
  | { ok: true; pendingOtherEmailCode: boolean }
  | { ok: false; reason: PhoneVerifyFailure };

export function useSignInChannels() {
  const supabase = createSBBrowserClient();
  const utils = trpc.useUtils();

  const refreshAccount = useCallback(async () => {
    await supabase.auth.refreshSession();
    await utils.account.getMyAccount.invalidate();
  }, [supabase, utils]);

  const requestChannelCode = useCallback(
    async ({
      channel,
      value,
    }: {
      channel: SignInChannel;
      value: string;
    }): Promise<RequestChannelCodeResult> => {
      let attributes: { email: string } | { phone: string };
      let isApplied: (user: EmailChangeUser & PhoneChangeUser) => boolean;

      if (channel === 'phone') {
        const parsed = safeParsePhoneNumber(normalizePhoneNumber(value));
        if (!parsed.success) {
          return { ok: false, reason: 'unknown' };
        }
        attributes = { phone: parsed.data };
        isApplied = (user) =>
          isPhoneChangeApplied({ user, phone: parsed.data });
      } else {
        attributes = { email: value };
        isApplied = (user) => isEmailChangeApplied({ user, email: value });
      }

      const { data, error } = await supabase.auth.updateUser(attributes);
      if (error) {
        if (error.code === `${channel}_exists`) {
          return { ok: false, reason: 'inUse' };
        }
        logger.error('settings: requestChannelCode failed', {
          error,
          channel,
        });
        return { ok: false, reason: 'unknown' };
      }
      if (data.user && isApplied(data.user)) {
        await refreshAccount();
        return { ok: true, needsOtp: false };
      }
      return { ok: true, needsOtp: true };
    },
    [supabase, refreshAccount],
  );

  const verifyChannelCode = useCallback(
    async ({
      channel,
      value,
      token,
    }: {
      channel: SignInChannel;
      value: string;
      token: string;
    }): Promise<VerifyChannelCodeResult> => {
      const answer =
        channel === 'email'
          ? await supabase.auth.verifyOtp({
              email: value.trim(),
              token,
              type: 'email_change',
            })
          : await supabase.auth.verifyOtp({
              phone: normalizePhoneNumber(value),
              token,
              type: 'phone_change',
            });

      if (answer.error) {
        logger.warn('settings: verifyChannelCode failed', {
          channel,
          code: answer.error.code,
          status: answer.error.status,
        });
        return { ok: false, reason: toVerifyFailureReason(answer.error) };
      }

      const { session } = answer.data;
      if (!session) {
        if (channel === 'email') {
          return { ok: true, pendingOtherEmailCode: true };
        }
        logger.error('settings: phone verify returned no session', {
          channel,
        });
        return { ok: false, reason: 'unknown' };
      }

      await refreshAccount();
      return { ok: true, pendingOtherEmailCode: false };
    },
    [supabase, refreshAccount],
  );

  return { requestChannelCode, verifyChannelCode };
}
