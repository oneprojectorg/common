/*
 * This route is used to handle the callback from OAuth providers.
 */
import {
  OAUTH_ACCOUNT_EXISTS_ERROR,
  OAUTH_LINK_FAILED_ERROR,
  isAccountExistsCode,
} from '@/utils/oauthLinkErrors';
import { createClient } from '@op/api/serverClient';
import { getSafeRedirectPath } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { logger } from '@op/logging';
import { createSBServerClient } from '@op/supabase/server';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export const GET = async (request: NextRequest) => {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  // Set by useClaimAccount's linkGoogle: a Google identity linked onto the
  // visitor's anonymous user.
  const isLink = searchParams.get('link') === '1';

  // On successful verification, always redirect the user to the app
  const useUrl = OPURLConfig('APP');

  // Errors are surfaced by LoginPanel via the `?error=` query param. Sending
  // them to the bare origin landed unauthed users on a page with no error UI.
  const errorRedirect = new URL('/login', request.nextUrl.origin).toString();
  const redirectPath = getSafeRedirectPath(searchParams.get('redirect'));

  // A failed link (the Google account already has one here, or the visitor
  // backed out) comes back with no code. Sign-in errors keep their old path.
  if (isLink && !code && searchParams.get('error')) {
    const loginUrl = new URL(errorRedirect);
    const errorCode = searchParams.get('error_code');
    loginUrl.searchParams.set(
      'error',
      isAccountExistsCode(errorCode)
        ? OAUTH_ACCOUNT_EXISTS_ERROR
        : OAUTH_LINK_FAILED_ERROR,
    );
    if (redirectPath !== null) {
      loginUrl.searchParams.set('redirect', redirectPath);
    }
    if (!isAccountExistsCode(errorCode)) {
      logger.warn('Linking a Google identity failed', { errorCode });
    }
    return NextResponse.redirect(loginUrl);
  }

  if (code) {
    const supabase = await createSBServerClient();

    // Linking keeps the anonymous user's id, so a returning id that matches
    // the session held before the exchange is a claim: it is exempt from the
    // allow-list below, as the email and phone claims are. A fresh sign-up
    // has a new id and stays gated.
    const claimingUserId = isLink
      ? (await supabase.auth.getUser()).data.user?.id
      : undefined;

    const { data: authData, error } =
      await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      logger.error('OAuth code exchange failed', { error });

      // return the user to an error page with some instructions
      return NextResponse.redirect(
        `${errorRedirect}?error=${error.message || 'There was an error signing you in.'}`,
      );
    }

    const isClaim =
      claimingUserId !== undefined && authData.user?.id === claimingUserId;

    if (isClaim) {
      // Not gated: see claimingUserId.
    } else if (authData.user?.email) {
      // Check if the user is allowed to login
      // Note: User and profile are automatically created by database trigger
      // when Supabase creates the auth.users record
      try {
        const client = await createClient();
        await client.account.login({
          email: authData.user.email,
          usingOAuth: true,
        });
      } catch (error) {
        // If the user is not invited or not registered, sign them out
        await supabase.auth.signOut();

        if (error instanceof Error) {
          return NextResponse.redirect(
            `${errorRedirect}?error=${error.message}`,
          );
        }

        return NextResponse.redirect(
          `${errorRedirect}?error=${'Unable to verify your email address. Please try again.'}`,
        );
      }
    } else {
      await supabase.auth.signOut();

      return NextResponse.redirect(
        `${errorRedirect}?error=${'Unable to verify your email address. Please try again.'}`,
      );
    }
  }

  if (redirectPath !== null) {
    return NextResponse.redirect(new URL(redirectPath, useUrl.ENV_URL));
  }

  return NextResponse.redirect(useUrl.ENV_URL);
};
