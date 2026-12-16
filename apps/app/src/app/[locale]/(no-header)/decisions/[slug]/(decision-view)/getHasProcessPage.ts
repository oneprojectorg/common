import { getUser } from '@/utils/getUser';
import { cache } from 'react';

import { isOldDecisionPageRequested } from './isOldDecisionPageRequested';

/**
 * Whether the viewer gets the process page and its top bar at /decisions/[slug]
 * and /current. Logged-out and guest viewers keep the old page until the
 * process page launches.
 */
export const getHasProcessPage = cache(async () => {
  const user = await getUser();
  return Boolean(
    user && !user.isAnonymous && !(await isOldDecisionPageRequested()),
  );
});
