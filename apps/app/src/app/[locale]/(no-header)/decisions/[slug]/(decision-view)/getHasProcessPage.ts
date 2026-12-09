import { getUser } from '@/utils/getUser';
import { isServerFeatureEnabled } from '@op/common';
import { cache } from 'react';

import { isOldDecisionPageRequested } from './isOldDecisionPageRequested';

/**
 * Whether the viewer gets the process page and its top bar at /decisions/[slug]
 * and /current, and is sent there from the old editor at /edit. Logged-out and
 * guest viewers keep the old page until the process page launches.
 */
export const getHasProcessPage = cache(async () => {
  const user = await getUser();
  if (!user || user.isAnonymous || (await isOldDecisionPageRequested())) {
    return false;
  }
  return isServerFeatureEnabled({
    key: 'new_process_admin_enabled',
    distinctId: user.authUserId,
  });
});
