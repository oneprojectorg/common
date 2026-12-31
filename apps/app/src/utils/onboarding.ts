import type { CommonUser } from '@op/api/encoders';
import { getSafeRedirectPath, isSafeRedirectPath } from '@op/common/client';

/**
 * Whether a viewer must be sent through the onboarding flow at /start.
 *
 * Only a genuine, not-yet-onboarded account qualifies. Public (no-session)
 * visitors have no account, and anonymous sign-ins are intentionally
 * email-less and never onboarded — neither should be pulled into onboarding.
 */
export const shouldRedirectToOnboarding = (
  user: CommonUser | null | undefined,
): boolean => Boolean(user && !user.isAnonymous && !user.onboardedAt);

/**
 * The destination /start sends an onboarded account on to, or null to show
 * onboarding. A Google sign-in from a claim dialog lands on /start even when
 * the account already exists. Without a destination the page still renders,
 * since `/` is a 403 for a non-member.
 */
export const getOnboardedExit = (
  user: CommonUser | null | undefined,
  redirectParam: string | null,
): string | null =>
  user?.onboardedAt ? getSafeRedirectPath(redirectParam) : null;

/**
 * The `/start` redirect target, preserving the full destination (the proxy's
 * `x-pathname` + `x-search` headers) via `?redirect=` so the user returns there
 * — query string and all — after onboarding.
 */
export const buildOnboardingRedirect = (
  pathname: string | null,
  search?: string | null,
): string => {
  const dest = pathname ? `${pathname}${search ?? ''}` : pathname;

  return isSafeRedirectPath(dest)
    ? `/en/start?redirect=${encodeURIComponent(dest)}`
    : '/en/start';
};
