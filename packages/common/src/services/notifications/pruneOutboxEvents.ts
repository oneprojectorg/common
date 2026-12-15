import { db } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import { and, isNotNull, lt, sql } from 'drizzle-orm';

export const OUTBOX_RETENTION_DAYS = 30;

export const pruneOutboxEvents = async () => {
  const deleted = await db
    .delete(eventOutbox)
    .where(
      and(
        isNotNull(eventOutbox.sentAt),
        lt(
          eventOutbox.sentAt,
          sql`(now() AT TIME ZONE 'utc'::text) - make_interval(days => ${OUTBOX_RETENTION_DAYS})`,
        ),
      ),
    )
    .returning({ id: eventOutbox.id });

  return { deleted: deleted.length };
};
