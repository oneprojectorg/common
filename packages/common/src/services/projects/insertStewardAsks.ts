import type { TransactionType } from '@op/db/client';
import { profileStewards } from '@op/db/schema';
import { Events } from '@op/events';

import { writeOutboxEvent } from '../notifications/writeOutboxEvent';

/**
 * Asks organizations to steward a project, inside the caller's transaction:
 * a pending link for each, and the `projectStewardAsked` notification. The
 * caller asserts access and leaves out organizations that have a live link.
 */
export const insertStewardAsks = async ({
  tx,
  profileId,
  stewardProfileIds,
  createdByProfileId,
  actorAuthUserId,
}: {
  tx: TransactionType;
  /** The project's profile. */
  profileId: string;
  stewardProfileIds: string[];
  createdByProfileId: string;
  actorAuthUserId: string;
}): Promise<void> => {
  if (stewardProfileIds.length === 0) {
    return;
  }

  await tx.insert(profileStewards).values(
    stewardProfileIds.map((stewardProfileId) => ({
      profileId,
      stewardProfileId,
      createdByProfileId,
    })),
  );

  for (const stewardProfileId of stewardProfileIds) {
    await writeOutboxEvent({
      eventName: Events.projectStewardAsked.name,
      payload: {
        projectProfileId: profileId,
        stewardProfileId,
        actorAuthUserId,
      },
      db: tx,
    });
  }
};
