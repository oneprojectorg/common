import { trackEvent } from '@op/analytics';
import type { CommonUser } from '@op/api/encoders';
import { logger } from '@op/logging';
import { headers } from 'next/headers';
import { forbidden, redirect } from 'next/navigation';

import { getLoginHref } from './getLoginHref';

export async function assertRealAccount({
  user,
  linkAnonymous = false,
}: {
  user: CommonUser | null | undefined;
  linkAnonymous?: boolean;
}): Promise<CommonUser> {
  if (user && !user.isAnonymous) {
    return user;
  }

  const requestHeaders = await headers();
  // Decision routes keep the open panel and proposal in the query string.
  const attempted = `${requestHeaders.get('x-pathname') ?? ''}${
    requestHeaders.get('x-search') ?? ''
  }`;

  redirect(
    getLoginHref({
      attempted,
      linkMode: linkAnonymous && user?.isAnonymous === true,
    }),
  );
}

/**
 * The walled-garden gate. Use in the layout of any closed-network route group.
 *
 * - No session (or an anonymous one) → redirect to login (preserving the
 *   attempted path and its query string so the user lands back there after
 *   signing in): logging in can grant access.
 * - A real account that isn't a network member → `forbidden()`: logging in as
 *   the same account won't help, so show the no-access screen.
 *
 * `allowNonMembers` admits a real (non-anonymous) account that isn't a network
 * member — used by the promote/anon-upgrade onboarding. Anonymous still redirects.
 *
 * Returns the admitted user, since an async function cannot narrow its argument.
 */
export async function assertWalledGardenAccess(
  user: CommonUser | null | undefined,
  { allowNonMembers = false }: { allowNonMembers?: boolean } = {},
): Promise<CommonUser> {
  const account = await assertRealAccount({ user });

  if (!allowNonMembers && !account.isNetworkMember) {
    await trackForbidden(account);
    forbidden();
  }

  return account;
}

async function trackForbidden(user: CommonUser) {
  try {
    await trackEvent({
      distinctId: user.authUserId,
      event: 'walled_garden_forbidden',
      properties: { path: (await headers()).get('x-pathname') },
    });
  } catch (error) {
    logger.warn('Failed to track a walled garden 403', { error });
  }
}
