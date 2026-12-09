import { cookies } from 'next/headers';

export const OLD_DECISION_PAGE_COOKIE = 'e2e-old-decision-page';

/**
 * Lets an e2e spec keep testing the old decision page, which every e2e viewer
 * would otherwise lose because e2e builds turn every flag on. NEXT_PUBLIC_E2E
 * is fixed when the app is built, so no other build reads the cookie.
 */
export const isOldDecisionPageRequested = async () =>
  process.env.NEXT_PUBLIC_E2E === 'true' &&
  (await cookies()).get(OLD_DECISION_PAGE_COOKIE)?.value === '1';
