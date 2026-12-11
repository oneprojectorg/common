import { db } from '@op/db/client';
import { eventOutbox, profileInvites } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

export const invitesSentPayloads = async (profileId: string) => {
  const rows = await db
    .select({ payload: eventOutbox.payload })
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.profileInviteSent.name),
        sql`exists (
          select 1 from ${profileInvites}
          where ${profileInvites.profileId} = ${profileId}
            and ${eventOutbox.payload}->'inviteIds' ? ${profileInvites.id}::text
        )`,
      ),
    )
    .orderBy(eventOutbox.createdAt);
  return rows.map(({ payload }) => payload);
};
