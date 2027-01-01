'use client';

import { trpc } from '@op/api/client';
import {
  isSafeRedirectPath,
  normalizePhoneNumber,
  safeParsePhoneNumber,
} from '@op/common/client';
import { SUPPORTED_LOCALES } from '@op/common/locales';
import { logger } from '@op/logging/client';
import { createSBBrowserClient } from '@op/supabase/client';
import { useCallback } from 'react';

import { i18nConfig } from '@/lib/i18n/config';
import type { TranslateFn } from '@/lib/i18n/routing';

import {
  isEmailChangeApplied,
  isPhoneChangeApplied,
} from './channelChangeApplied';
import type { PhoneVerifyResult } from './phoneAuth/types';
import { toVerifyResult } from './phoneAuth/verifyResult';

/**
 * Claim a full account by linking an email or phone (via OTP), or a Google
 * identity, onto the visitor's anonymous Supabase user, so anything they created while anonymous
 * stays theirs. With `mintAnonSession`, a visitor with no session at all gets
 * an anonymous user minted first, making this also the signup path for public
 * decision processes — it deliberately never touches `account.login`, so the
 * invite-only allowList gate does not apply.
 *
 * Consumed by `LinkAccountPanel` (/login?link=1) and `JoinAccountModal` (the
 * header "Join" button on public decisions). UI state (steps, errors, i18n)
 * stays in the consumers; this hook only owns the Supabase calls.
 */

export type ClaimEmailResult =
  | { ok: true; needsOtp: boolean }
  | {
      ok: false;
      /** Supabase error code (e.g. 'email_exists') — for copy mapping. */
      code?: string;
      /** Raw Supabase message. Not for display: English-only. */
      message?: string;
      /**
       * The current session already belongs to a full account (e.g. the user
       * signed in from another tab while a stale Join button was showing).
       * Proceeding would have started a real email change on the full account.
       */
      alreadySignedIn?: boolean;
    };

export type ClaimVerifyResult = PhoneVerifyResult;

/** Shared flag→copy mapping for failed `requestEmailCode` results. */
export function getClaimEmailErrorMessage(
  result: Extract<ClaimEmailResult, { ok: false }>,
  t: TranslateFn,
): string {
  if (result.alreadySignedIn) {
    return t('onboarding.alreadySignedInError');
  }
  // One generic message for every failure, so the reply never confirms that
  // an address already has an account. `email_exists` is expected, not an
  // error worth logging; the others keep the code findable without logging
  // the raw Supabase message, which can echo the email back.
  if (result.code !== 'email_exists') {
    logger.error('claim: requestEmailCode failed', { code: result.code });
  }
  return t('onboarding.emailCodeNotSentError');
}

/** The phone counterpart of {@link getClaimEmailErrorMessage}. */
export function getClaimPhoneErrorMessage(
  result: Extract<ClaimEmailResult, { ok: false }>,
  t: TranslateFn,
): string {
  if (result.alreadySignedIn) {
    return t('onboarding.alreadySignedInError');
  }
  // Same reasoning as getClaimEmailErrorMessage: a taken number gets the
  // generic message, and the raw message can echo the number back.
  if (result.code !== 'phone_exists') {
    logger.error('claim: requestPhoneCode failed', { code: result.code });
  }
  return t('onboarding.phoneCodeNotSentError');
}

interface OnboardingPathOptions {
  /** False asks for the policies alone. */
  personalDetails?: boolean;
}

/**
 * The promote-onboarding URL that returns to `dest` when done. `dest` must
 * carry the locale prefix — the locale-less /login route and the modal both
 * pass a localized pathname.
 *
 * Exported separately from {@link goToOnboarding} so a redirect-based flow
 * (Google OAuth) can hand this to the auth callback's own `redirect` param
 * instead of navigating client-side.
 */
export function getOnboardingPath(
  dest: string | null,
  { personalDetails = true }: OnboardingPathOptions = {},
): string {
  const safeDest = dest && isSafeRedirectPath(dest) ? dest : '/';
  // A safe path isn't necessarily locale-prefixed (e.g. /info/tos), so
  // validate the first segment before building the /start URL from it.
  const firstSegment = safeDest.split(/[/?#]/)[1] ?? '';
  const locale = SUPPORTED_LOCALES.some((l) => l === firstSegment)
    ? firstSegment
    : i18nConfig.defaultLocale;
  const details = personalDetails ? '' : '&details=0';
  return `/${locale}/start?promote=1${details}&redirect=${encodeURIComponent(safeDest)}`;
}

/** After linking, route through promote onboarding. See {@link getOnboardingPath}. */
export function goToOnboarding(
  dest: string | null,
  options?: OnboardingPathOptions,
) {
  window.location.href = getOnboardingPath(dest, options);
}

export function useClaimAccount() {
  const supabase = createSBBrowserClient();
  const utils = trpc.useUtils();

  /**
   * Refuses a full account: it has nothing to claim, and updateUser on it
   * would start a real email or phone change. Reachable via a stale-cache
   * Join button (cross-tab sign-in within getMyAccount's staleTime).
   */
  const ensureAnonSession = useCallback(
    async (
      mintAnonSession: boolean,
    ): Promise<Extract<ClaimEmailResult, { ok: false }> | null> => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session && !sessionData.session.user.is_anonymous) {
        return { ok: false, alreadySignedIn: true };
      }
      if (!sessionData.session && mintAnonSession) {
        // Mint an anonymous user to link onto (same as useCreateProposal
        // before attributing a draft).
        const { error } = await supabase.auth.signInAnonymously();
        if (error) {
          return { ok: false, code: error.code, message: error.message };
        }
        // The new session isn't reflected in the cached account query.
        // Fire-and-forget: the refetch only matters if the flow is abandoned,
        // and every success path ends in a full navigation anyway.
        void utils.account.getMyAccount.invalidate();
      }
      return null;
    },
    [supabase, utils],
  );

  /**
   * Attach `email` to the visitor's anon user. `updateUser({ email })` sends
   * an OTP when email confirmations are on (`needsOtp: true`); with them off
   * the change applies immediately and the session is refreshed so the token
   * drops its stale anonymous claims (`needsOtp: false`).
   *
   * `mintAnonSession` signs in anonymously first when there is no session
   * (the Join modal's public-visitor path). LinkAccountPanel leaves it off:
   * its route requires an anon session at render, and if that session died
   * before submit the claim must fail loudly rather than silently linking the
   * email onto a fresh empty account (orphaning the visitor's proposal).
   */
  const requestEmailCode = useCallback(
    async (
      email: string,
      { mintAnonSession = false }: { mintAnonSession?: boolean } = {},
    ): Promise<ClaimEmailResult> => {
      const refused = await ensureAnonSession(mintAnonSession);
      if (refused) {
        return refused;
      }

      // updateUser fails with code 'email_exists' when the email already
      // belongs to another account — getClaimEmailErrorMessage answers it
      // with the generic copy so the reply does not confirm the account.
      const { data, error } = await supabase.auth.updateUser({ email });
      if (error) {
        return { ok: false, code: error.code, message: error.message };
      }
      // No pending change + email already set ⇒ applied immediately (no OTP).
      if (isEmailChangeApplied({ user: data.user, email })) {
        await supabase.auth.refreshSession();
        return { ok: true, needsOtp: false };
      }
      return { ok: true, needsOtp: true };
    },
    [supabase, ensureAnonSession],
  );

  /**
   * The phone counterpart of {@link requestEmailCode}: attach `phone` to the
   * visitor's anon user with `updateUser({ phone })`.
   *
   * This is a phone *change*, which is one of the two writes GoTrue's SMS
   * autoconfirm applies without checking a code. With autoconfirm on, the
   * number is confirmed on the spot and `needsOtp` is false — the visitor
   * would claim an account against a number they need not hold. The
   * `enable_confirmations = true` this repository ships keeps that off, so the
   * `needsOtp: false` branch is reachable only where a deployment has turned
   * autoconfirm back on.
   */
  const requestPhoneCode = useCallback(
    async (
      phone: string,
      { mintAnonSession = false }: { mintAnonSession?: boolean } = {},
    ): Promise<ClaimEmailResult> => {
      const parsed = safeParsePhoneNumber(normalizePhoneNumber(phone));
      if (!parsed.success) {
        return { ok: false, message: parsed.error.message };
      }
      const refused = await ensureAnonSession(mintAnonSession);
      if (refused) {
        return refused;
      }

      const { data, error } = await supabase.auth.updateUser({
        phone: parsed.data,
      });
      if (error) {
        return { ok: false, code: error.code, message: error.message };
      }

      if (isPhoneChangeApplied({ user: data.user, phone: parsed.data })) {
        await supabase.auth.refreshSession();
        return { ok: true, needsOtp: false };
      }
      return { ok: true, needsOtp: true };
    },
    [supabase, ensureAnonSession],
  );

  /** Confirm the OTP — the claim is a phone *change* on the anon user. */
  const verifyPhoneCode = useCallback(
    async ({
      phone,
      token,
    }: {
      phone: string;
      token: string;
    }): Promise<ClaimVerifyResult> => {
      const answer = await supabase.auth.verifyOtp({
        phone: normalizePhoneNumber(phone),
        token,
        type: 'phone_change',
      });
      const result = toVerifyResult(answer);
      if (!result.ok) {
        logger.error('claim: verifyPhoneCode failed', {
          code: answer.error?.code,
          status: answer.error?.status,
        });
      }
      return result;
    },
    [supabase],
  );

  /** Confirm the OTP — the claim is an email *change* on the anon user. */
  const verifyEmailCode = useCallback(
    async ({
      email,
      token,
    }: {
      email: string;
      token: string;
    }): Promise<ClaimVerifyResult> => {
      const answer = await supabase.auth.verifyOtp({
        email,
        token,
        type: 'email_change',
      });
      const result = toVerifyResult(answer);
      if (!result.ok) {
        logger.error('claim: verifyEmailCode failed', {
          code: answer.error?.code,
          status: answer.error?.status,
        });
      }
      return result;
    },
    [supabase],
  );

  /**
   * Link a Google identity onto the visitor's anon user, then come back
   * through `/api/auth/callback` with `link=1`. Linking keeps the user's id,
   * which is how the callback tells this claim from a fresh sign-up that the
   * invite-only allow-list must gate. Needs manual linking on in GoTrue.
   */
  const linkGoogle = useCallback(
    async ({
      redirect,
      mintAnonSession = false,
    }: {
      redirect: string;
      mintAnonSession?: boolean;
    }): Promise<ClaimEmailResult> => {
      const refused = await ensureAnonSession(mintAnonSession);
      if (refused) {
        return refused;
      }
      const callbackUrl = new URL('/api/auth/callback', window.location.origin);
      callbackUrl.searchParams.set('link', '1');
      callbackUrl.searchParams.set('redirect', redirect);
      const { error } = await supabase.auth.linkIdentity({
        provider: 'google',
        options: { redirectTo: callbackUrl.toString() },
      });
      if (error) {
        return { ok: false, code: error.code, message: error.message };
      }
      return { ok: true, needsOtp: false };
    },
    [supabase, ensureAnonSession],
  );

  return {
    requestEmailCode,
    verifyEmailCode,
    requestPhoneCode,
    verifyPhoneCode,
    linkGoogle,
  };
}
