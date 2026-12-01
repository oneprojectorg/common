'use client';

import { trpc } from '@op/api/client';
import { normalizePhoneNumber, safeParsePhoneNumber } from '@op/common/client';
import { logger } from '@op/logging/client';
import { createSBBrowserClient } from '@op/supabase/client';
import { useCallback } from 'react';

import {
  isEmailChangeApplied,
  isPhoneChangeApplied,
} from '@/hooks/channelChangeApplied';
import type { PhoneVerifyFailure } from '@/hooks/phoneAuth/types';
import { toVerifyFailureReason } from '@/hooks/phoneAuth/verifyResult';

import type { SignInChannel } from './signInChannels';

export type RequestChannelCodeResult =
  | { ok: true; needsOtp: boolean }
  | {
      ok: false;
      /** Supabase error code (e.g. 'email_exists') — for copy mapping. */
      code?: string;
    };

export type VerifyChannelCodeResult =
  | {
      ok: true;
      /**
       * The first half of GoTrue's double email confirmation was accepted;
       * the change applies once the code sent to the other address is
       * entered too.
       */
      pendingOtherEmailCode: boolean;
    }
  | { ok: false; reason: PhoneVerifyFailure };

export type RequestChannelCode = (params: {
  channel: SignInChannel;
  value: string;
}) => Promise<RequestChannelCodeResult>;

export type VerifyChannelCode = (params: {
  channel: SignInChannel;
  value: string;
  token: string;
}) => Promise<VerifyChannelCodeResult>;

/**
 * Change or add the sign-in email and phone of a full account with
 * `updateUser` plus an OTP check. `useClaimAccount` is the anonymous-session
 * counterpart; this hook owns only the Supabase calls, and the UI state
 * stays in `SignInChannelRow`.
 */
export function useSignInChannels(): {
  requestChannelCode: RequestChannelCode;
  verifyChannelCode: VerifyChannelCode;
} {
  const supabase = createSBBrowserClient();
  const utils = trpc.useUtils();

  const refreshAccount = useCallback(async () => {
    await supabase.auth.refreshSession();
    // The users.email mirror sits behind the server's user cache, which only
    // server mutations purge. Bust it before the refetch or getMyAccount
    // serves the old email for hours.
    await utils.client.account.invalidateMyAccountCache.mutate();
    await utils.account.getMyAccount.invalidate();
  }, [supabase, utils]);

  const requestChannelCode: RequestChannelCode = useCallback(
    async ({ channel, value }) => {
      if (channel === 'phone') {
        const parsed = safeParsePhoneNumber(normalizePhoneNumber(value));
        if (!parsed.success) {
          return { ok: false };
        }

        const { data, error } = await supabase.auth.updateUser({
          phone: parsed.data,
        });
        if (error) {
          // A taken number gets the same generic copy as every other
          // failure, so the reply never confirms an account exists.
          if (error.code !== 'phone_exists') {
            logger.error('settings: requestChannelCode failed', {
              channel,
              code: error.code,
            });
          }
          return { ok: false, code: error.code };
        }
        if (isPhoneChangeApplied({ user: data.user, phone: parsed.data })) {
          await refreshAccount();
          return { ok: true, needsOtp: false };
        }
        return { ok: true, needsOtp: true };
      }

      const { data, error } = await supabase.auth.updateUser({ email: value });
      if (error) {
        if (error.code !== 'email_exists') {
          logger.error('settings: requestChannelCode failed', {
            channel,
            code: error.code,
          });
        }
        return { ok: false, code: error.code };
      }
      if (isEmailChangeApplied({ user: data.user, email: value })) {
        await refreshAccount();
        return { ok: true, needsOtp: false };
      }
      return { ok: true, needsOtp: true };
    },
    [supabase, refreshAccount],
  );

  const verifyChannelCode: VerifyChannelCode = useCallback(
    async ({ channel, value, token }) => {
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
        logger.error('settings: verifyChannelCode failed', {
          channel,
          code: answer.error.code,
          status: answer.error.status,
        });
        return { ok: false, reason: toVerifyFailureReason(answer.error) };
      }

      const { user, session } = answer.data;
      if (channel === 'email' && !session && user?.new_email) {
        return { ok: true, pendingOtherEmailCode: true };
      }
      if (!session && !user) {
        // GoTrue answered 200 with nothing to show for it. Report a failed
        // check rather than claim a change it did not confirm.
        return { ok: false, reason: 'wrong_code' };
      }

      await refreshAccount();
      return { ok: true, pendingOtherEmailCode: false };
    },
    [supabase, refreshAccount],
  );

  return { requestChannelCode, verifyChannelCode };
}
