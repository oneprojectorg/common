import { getUser } from '@/utils/getUser';
import { isServerFeatureEnabled } from '@op/common';

import { isOldDecisionPageRequested } from './isOldDecisionPageRequested';

/** Logged-out and guest viewers keep the old header until the process page launches. */
export const getHasProcessTopBar = async () => {
  const user = await getUser();
  if (!user || user.isAnonymous || (await isOldDecisionPageRequested())) {
    return false;
  }
  return isServerFeatureEnabled({
    key: 'new_process_admin_enabled',
    distinctId: user.authUserId,
  });
};
