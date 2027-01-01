/**
 * The `?error=` value /api/auth/callback sends to /login when a Google
 * account could not be linked to a visitor's anonymous user because it, or
 * its address, already has an account. LoginPanel shows its own copy for it.
 */
export const OAUTH_ACCOUNT_EXISTS_ERROR = 'account_exists';

/** Any other failed link; LoginPanel shows its translated sign-in error. */
export const OAUTH_LINK_FAILED_ERROR = 'link_failed';

/** GoTrue error codes for an identity or address that belongs to an account. */
const ACCOUNT_EXISTS_CODES = new Set([
  'identity_already_exists',
  'email_exists',
]);

export const isAccountExistsCode = (code: string | null): boolean =>
  code !== null && ACCOUNT_EXISTS_CODES.has(code);
