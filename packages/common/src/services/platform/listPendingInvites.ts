import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';

import type { AccessRoleMinimal } from '../access/schemas/accessRole';
import { escapeLikePattern } from '../decision/utils/search';

const PENDING_INVITES_LIMIT = 50;

type PendingInvite = {
  id: string;
  email: string;
  createdAt: string | null;
  accessRole: AccessRoleMinimal;
  processInstance: { id: string; name: string } | null;
};

/** Newest pending decision-process invites whose email contains `query`. */
export const listPendingInvites = async ({
  query,
}: {
  query: string;
}): Promise<{ items: PendingInvite[]; hasMore: boolean }> => {
  const invites = await db.query.profileInvites.findMany({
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
    limit: PENDING_INVITES_LIMIT + 1,
  });

  return {
    items: invites
      .slice(0, PENDING_INVITES_LIMIT)
      .map(({ profile, ...invite }) => ({
        ...invite,
        processInstance: profile.processInstance,
      })),
    hasMore: invites.length > PENDING_INVITES_LIMIT,
  };
};
