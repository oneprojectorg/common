import { type SQL, and, db, eq, exists, sql } from '@op/db/client';
import { ProcessStatus, authUsers, processInstances } from '@op/db/schema';
import { type AccessGrant, permission } from 'access-zones';

import { type AccessUser, resolveAccountUserId } from './cacheKeys';

/** What any signed-in user holds on an Open process: view only. */
export const OPEN_DECISION_VIEWER_GRANT: AccessGrant = {
  access: { decisions: permission.READ },
};

/**
 * An Open process is one that is not a draft and whose admin did not mark it
 * Closed (`config.isPrivate`). A missing flag means Open.
 */
export const isOpenProcessInstance = (): SQL =>
  sql`(${processInstances.status} <> ${ProcessStatus.DRAFT} and (${processInstances.instanceData}->'config'->>'isPrivate') is distinct from 'true')`;

/**
 * The view-only grant for a signed-in caller on an Open process, or nothing.
 * Callers use it only when the caller has no grant of their own on the profile.
 * Anonymity is read from `auth.users`, because many callers pass only `{ id }`.
 */
export const getOpenDecisionViewerGrants = async ({
  user,
  profileId,
}: {
  user?: AccessUser;
  profileId: string;
}): Promise<AccessGrant[]> => {
  const authUserId = resolveAccountUserId(user);
  if (!authUserId) {
    return [];
  }

  const [openInstance] = await db
    .select({ id: processInstances.id })
    .from(processInstances)
    .where(
      and(
        eq(processInstances.profileId, profileId),
        isOpenProcessInstance(),
        exists(
          db
            .select({ id: authUsers.id })
            .from(authUsers)
            .where(
              and(
                eq(authUsers.id, authUserId),
                eq(authUsers.isAnonymous, false),
              ),
            ),
        ),
      ),
    )
    .limit(1);

  return openInstance ? [OPEN_DECISION_VIEWER_GRANT] : [];
};
