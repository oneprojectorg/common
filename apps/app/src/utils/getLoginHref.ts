import { isSafeRedirectPath } from '@op/common/client';

/**
 * The login URL that returns to `attempted` after signing in. `linkMode` opens
 * LinkAccountPanel, which keeps an anonymous visitor's content on the same auth
 * user; it bypasses the invite-only allow-list, so callers opt in.
 */
export function getLoginHref({
  attempted,
  linkMode = false,
}: {
  attempted: string | null;
  linkMode?: boolean;
}): string {
  const params = new URLSearchParams();
  if (linkMode) {
    params.set('link', '1');
  }
  if (isSafeRedirectPath(attempted)) {
    params.set('redirect', attempted);
  }

  const query = params.toString();

  return query ? `/login?${query}` : '/login';
}
