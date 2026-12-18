'use client';

import {
  type EmailChangeUser,
  type PhoneChangeUser,
  isEmailChangeApplied,
  isPhoneChangeApplied,
} from '@/hooks/channelChangeApplied';
import type { PhoneVerifyFailure } from '@/hooks/phoneAuth/types';
import { toVerifyFailureReason } from '@/hooks/phoneAuth/verifyResult';
import { getResendWait } from '@/utils/getResendWait';
import { trpc } from '@op/api/client';
import { normalizePhoneNumber, safeParsePhoneNumber } from '@op/common/client';
import { logger } from '@op/logging/client';
import { createSBBrowserClient } from '@op/supabase/client';
import { useCallback } from 'react';

import type { SignInChannel } from './signInChannels';

export type RequestChannelCodeResult =
  | { ok: true; needsOtp: boolean; refreshed: boolean }
  | { ok: false; reason: 'inUse' | 'unknown' }
  | { ok: false; reason: 'rateLimited'; retryAfterSeconds?: number };

export type VerifyChannelCodeResult =
  | { ok: true; pendingOtherEmailCode: boolean; refreshed: boolean }
  | { ok: false; reason: PhoneVerifyFailure };

export function useSignInChannels() {
  const supabase = createSBBrowserClient();
  const utils = trpc.useUtils();
  const { mutateAsync: syncEmailChange } =
    trpc.account.syncEmailChange.useMutation();

  const refreshAccount = useCallback(
    async (channel: SignInChannel): Promise<boolean> => {
      let { error } = await supabase.auth.refreshSession();
      if (error) {
        ({ error } = await supabase.auth.refreshSession());
      }
      if (error) {
        // the change is applied in GoTrue; only the session still carries the old value
        logger.error('settings: refreshSession failed after a channel change', {
          error,
        });
      }
      if (channel === 'email') {
        try {
          await syncEmailChange();
        } catch (syncError) {
          logger.error('settings: syncing an email change failed', {
            error: syncError,
          });
        }
      }
      await utils.account.getMyAccount.invalidate();
      return !error;
    },
    [supabase, utils, syncEmailChange],
  );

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
        const refusal = getResendWait(error);
        if (refusal) {
          return {
            ok: false,
            reason: 'rateLimited',
            retryAfterSeconds: refusal.retryAfterSeconds,
          };
        }
        logger.error('settings: requestChannelCode failed', {
          error,
          channel,
        });
        return { ok: false, reason: 'unknown' };
      }
      if (data.user && isApplied(data.user)) {
        const refreshed = await refreshAccount(channel);
        return { ok: true, needsOtp: false, refreshed };
      }
      return { ok: true, needsOtp: true, refreshed: true };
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
          return { ok: true, pendingOtherEmailCode: true, refreshed: true };
        }
        logger.error('settings: phone verify returned no session', {
          channel,
        });
        return { ok: false, reason: 'unknown' };
      }

      const refreshed = await refreshAccount(channel);
      return { ok: true, pendingOtherEmailCode: false, refreshed };
    },
    [supabase, refreshAccount],
  );

  return { requestChannelCode, verifyChannelCode };
}
