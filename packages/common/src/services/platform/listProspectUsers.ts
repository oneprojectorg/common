import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';

const PROSPECT_USERS_LIMIT = 50;

/**
 * List pending invites to decision processes whose email matches `query`, so
 * platform admins can find the process that invited a person before the person
 * accepts. Returns nothing when `query` is shorter than 2 characters.
 */
export const listProspectUsers = async ({ query }: { query: string }) => {
  const trimmedQuery = query.trim();
  if (trimmedQuery.length < 2) {
    return [];
  }

  return db.query.profileInvites.findMany({
    where: {
      acceptedOn: { isNull: true },
      profileEntityType: EntityType.DECISION,
      email: { ilike: `%${trimmedQuery}%` },
    },
    with: {
      accessRole: true,
      profile: {
        with: {
          processInstance: true,
        },
      },
    },
    orderBy: { createdAt: 'desc', id: 'desc' },
    limit: PROSPECT_USERS_LIMIT,
  });
};
