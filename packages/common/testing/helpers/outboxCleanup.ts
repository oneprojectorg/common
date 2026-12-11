import { db } from '@op/db/client';
import { eventOutbox, processInstances } from '@op/db/schema';
import { inArray, or, sql } from 'drizzle-orm';

// An outbox row has no foreign key, so deleting a test profile leaves the
// rows its posts wrote behind. A scheduled phase advance has no author, so its
// rows go with the decision profile's instances.
export const deleteOutboxRowsByAuthors = async (
  profileIds: ReadonlyArray<string>,
): Promise<void> => {
  if (profileIds.length === 0) {
    return;
  }
  const ids = [...profileIds];
  const instanceIds = db
    .select({ id: sql<string>`${processInstances.id}::text` })
    .from(processInstances)
    .where(inArray(processInstances.profileId, ids));
  await db
    .delete(eventOutbox)
    .where(
      or(
        inArray(sql`${eventOutbox.payload}->>'authorProfileId'`, ids),
        inArray(sql`${eventOutbox.payload}->>'sourceProfileId'`, ids),
        inArray(sql`${eventOutbox.payload}->>'senderProfileId'`, ids),
        inArray(sql`${eventOutbox.payload}->>'followerProfileId'`, ids),
        inArray(sql`${eventOutbox.payload}->>'joinedProfileId'`, ids),
        inArray(sql`${eventOutbox.payload}->>'processInstanceId'`, instanceIds),
      ),
    );
};
