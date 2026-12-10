import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { useCallback } from 'react';

import {
  hasProcessAnnouncementCookie,
  setProcessAnnouncementCookie,
} from './seenCookie';

/**
 * Records on the account that it has met the announcement. The cookie is set
 * only once that succeeds, so a failure tries again on the next visit.
 */
export const useRecordProcessAnnouncementSeen = () => {
  const utils = trpc.useUtils();
  const authUserId = useMaybeUser()?.authUserId;

  return useCallback(() => {
    if (!authUserId || hasProcessAnnouncementCookie(authUserId)) {
      return;
    }

    utils.client.notifications.markProcessAnnouncementSeen
      .mutate()
      .then(() => setProcessAnnouncementCookie(authUserId))
      .catch((error: unknown) => {
        logger.error('Process announcement was not recorded as seen', {
          error,
        });
      });
  }, [utils, authUserId]);
};
