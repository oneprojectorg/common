import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';

import { escapeLikePattern } from '../decision/utils/search';

const PENDING_INVITES_LIMIT = 50;

/**
 * List pending invites to decision processes whose email contains `query`, so
 * platform admins can find the process that invited a person before the person
 * accepts.
 */
export const listPendingInvites = async ({ query }: { query: string }) =>
  db.query.profileInvites.findMany({
    columns: { id: true, email: true, createdAt: true },
    where: {
      acceptedOn: { isNull: true },
      profileEntityType: EntityType.DECISION,
      email: { ilike: `%${escapeLikePattern(query)}%` },
    },
    with: {
      accessRole: { columns: { id: true, name: true, description: true } },
      profile: {
        columns: {},
        with: { processInstance: { columns: { id: true, name: true } } },
      },
    },
    orderBy: { createdAt: 'desc', id: 'desc' },
    limit: PENDING_INVITES_LIMIT,
  });
