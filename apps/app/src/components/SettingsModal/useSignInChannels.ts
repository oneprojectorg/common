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
  | { ok: false };

export type VerifyChannelCodeResult =
  | {
      ok: true;
      /** First half of the double email confirmation accepted; the code sent to the other address completes it. */
      pendingOtherEmailCode: boolean;
    }
  | { ok: false; reason: PhoneVerifyFailure };

/** Change the sign-in channels of a full account; `useClaimAccount` is the anonymous-session counterpart. */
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
      let isApplied: (user: EmailChangeUser & PhoneChangeUser) => boolean;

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
        // Only the code is logged: the raw message can echo the value.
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
        // A mistyped or stale code is an expected outcome, not an exception.
        logger.warn('settings: verifyChannelCode failed', {
          channel,
          code: answer.error.code,
          status: answer.error.status,
        });
        return { ok: false, reason: toVerifyFailureReason(answer.error) };
      }

      // Only a session proves the change applied. GoTrue answers the first
      // accepted code of a double email confirmation with 200 and no
      // session, and supabase-js then fabricates a "user" from the bare
      // message body, so the user object proves nothing.
      const { session } = answer.data;
      if (!session) {
        if (channel === 'email') {
          return { ok: true, pendingOtherEmailCode: true };
        }
        // A phone verify that answers 200 without a session is not a user
        // mistake; report it as unknown and leave a trace.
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
