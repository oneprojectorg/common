import { type SQL, and, db, eq, exists, sql } from '@op/db/client';
import { ProcessStatus, authUsers, processInstances } from '@op/db/schema';
import { type AccessGrant, type RoleOrGrant, permission } from 'access-zones';

import { type AccessUser, resolveAccountUserId } from './cacheKeys';
import { memoize } from './requestCache';

/** What any signed-in user holds on an Open process: view only. */
export const OPEN_DECISION_VIEWER_GRANT: AccessGrant = {
  access: { decisions: permission.READ },
};

/**
 * Whether these roles are only the Open-process viewer grant, which ranks
 * below any org-level grant the caller holds on the process's owner.
 */
export const isOpenDecisionViewerOnly = (roles: RoleOrGrant[]): boolean =>
  roles.length > 0 &&
  roles.every((role) => role === OPEN_DECISION_VIEWER_GRANT);

/**
 * An Open process is one that is not a draft and whose admin did not mark it
 * Closed (`config.isPrivate`). A missing flag means Open.
 */
export const openProcessInstanceCondition = (): SQL =>
  sql`(${processInstances.status} <> ${ProcessStatus.DRAFT} and (${processInstances.instanceData}->'config'->>'isPrivate') is distinct from 'true')`;

/**
 * The view-only grant for a signed-in caller on an Open process, or nothing.
 * Callers use it only when the caller has no grant of their own on the profile.
 * Anonymity is read from `auth.users`, because many callers pass only `{ id }`.
 */
export const getOpenDecisionViewerGrants = memoize(
  async ({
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

    // db.select: the JSON predicate and the auth.users check need raw SQL.
    const [openInstance] = await db
      .select({ id: processInstances.id })
      .from(processInstances)
      .where(
        and(
          eq(processInstances.profileId, profileId),
          openProcessInstanceCondition(),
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
  },
  ({ user, profileId }) => `${profileId}:${resolveAccountUserId(user) ?? ''}`,
);
