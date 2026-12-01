'use client';

import {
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
  | { ok: false };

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

/**
 * Change or add the sign-in email and phone of a full account with
 * `updateUser` plus an OTP check. `useClaimAccount` is the anonymous-session
 * counterpart; this hook owns only the Supabase calls, and the UI state
 * stays in `SignInChannelRow`.
 */
export function useSignInChannels() {
  const supabase = createSBBrowserClient();
  const utils = trpc.useUtils();

  const refreshAccount = useCallback(async () => {
    // The refreshed JWT carries the new channel, and getMyAccount reads
    // both channels from it, so no server cache needs a purge.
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
      let isApplied: (user: {
        email?: string;
        new_email?: string;
        phone?: string;
        new_phone?: string;
      }) => boolean;

      if (channel === 'phone') {
        const parsed = safeParsePhoneNumber(normalizePhoneNumber(value));
        if (!parsed.success) {
          return { ok: false };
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
        // A taken address or number gets the same generic copy as every
        // other failure, so the reply never confirms an account exists.
        if (error.code !== `${channel}_exists`) {
          logger.error('settings: requestChannelCode failed', {
            channel,
            code: error.code,
          });
        }
        return { ok: false };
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
