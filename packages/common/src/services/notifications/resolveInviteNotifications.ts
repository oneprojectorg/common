import type { DbClient } from '@op/db/client';

import { resolveNotifications } from './resolveNotifications';
import { PROFILE_INVITED } from './views';

export const resolveInviteNotifications = ({
  db,
  inviteIds,
}: {
  db: DbClient;
  inviteIds: ReadonlyArray<string>;
}) =>
  resolveNotifications({
    db,
    verb: PROFILE_INVITED,
    objectType: 'profileInvite',
    objectIds: inviteIds,
  });
