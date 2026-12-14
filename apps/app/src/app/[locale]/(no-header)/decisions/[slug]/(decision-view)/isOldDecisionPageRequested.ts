import { cookies } from 'next/headers';

export const OLD_DECISION_PAGE_COOKIE = 'e2e-old-decision-page';

/**
 * Lets an e2e spec test the old decision page as a signed-in viewer, who
 * otherwise gets the process page. The cookie counts only where
 * NEXT_PUBLIC_E2E is "true", so a visitor cannot turn it on alone.
 */
export const isOldDecisionPageRequested = async () =>
  process.env.NEXT_PUBLIC_E2E === 'true' &&
  (await cookies()).get(OLD_DECISION_PAGE_COOKIE)?.value === '1';
