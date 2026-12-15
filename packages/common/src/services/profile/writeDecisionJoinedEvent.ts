import { type TransactionType, eq } from '@op/db/client';
import { users } from '@op/db/schema';
import { Events } from '@op/events';

import { writeOutboxEvent } from '../notifications/writeOutboxEvent';

export const writeDecisionJoinedEvent = async ({
  tx,
  decisionProfileId,
  authUserId,
  inviteId,
}: {
  tx: TransactionType;
  decisionProfileId: string;
  authUserId: string;
  inviteId: string;
}) => {
  const [joiner] = await tx
    .select({ profileId: users.profileId })
    .from(users)
    .where(eq(users.authUserId, authUserId));
  if (!joiner?.profileId) {
    return;
  }
  await writeOutboxEvent({
    eventName: Events.decisionJoined.name,
    payload: {
      decisionProfileId,
      joinedProfileId: joiner.profileId,
      inviteId,
    },
    db: tx,
  });
};
