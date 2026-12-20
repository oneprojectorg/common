import { db } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import { inArray, or, sql } from 'drizzle-orm';

// An outbox row has no foreign key, so deleting a test profile leaves the
// rows its posts, steward asks and archives wrote behind.
export const deleteOutboxRowsForProfiles = async (
  profileIds: ReadonlyArray<string>,
): Promise<void> => {
  if (profileIds.length === 0) {
    return;
  }
  await db
    .delete(eventOutbox)
    .where(
      or(
        inArray(sql`${eventOutbox.payload}->>'authorProfileId'`, [
          ...profileIds,
        ]),
        inArray(sql`${eventOutbox.payload}->>'stewardProfileId'`, [
          ...profileIds,
        ]),
        inArray(sql`${eventOutbox.payload}->>'projectProfileId'`, [
          ...profileIds,
        ]),
      ),
    );
};
