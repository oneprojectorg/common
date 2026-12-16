import { db } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import { inArray, sql } from 'drizzle-orm';

// An outbox row has no foreign key, so deleting a test profile leaves the
// rows its posts wrote behind.
export const deleteOutboxRowsByAuthors = async (
  profileIds: ReadonlyArray<string>,
): Promise<void> => {
  if (profileIds.length === 0) {
    return;
  }
  await db
    .delete(eventOutbox)
    .where(
      inArray(sql`${eventOutbox.payload}->>'authorProfileId'`, [...profileIds]),
    );
};
