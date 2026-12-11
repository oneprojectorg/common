import { acceptProfileInvite } from '@op/common';
import { supabaseTestAdminClient } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

import { seedDecisionInvites } from './profileInvites';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

// Through the invite and accept services, so the event comes from a real
// outbox row.
export const seedDecisionJoin = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const seed = await seedDecisionInvites(task, onTestFinished);
  if (!supabaseTestAdminClient) {
    throw new Error('Seed failed: no admin client');
  }
  const { data } = await supabaseTestAdminClient.auth.admin.getUserById(
    seed.invitee.authUserId,
  );
  if (!data.user) {
    throw new Error('Seed failed: no auth user for the invitee');
  }
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(
        and(
          eq(activities.objectType, 'decisionJoin'),
          eq(activities.objectId, seed.inviteeInviteId),
        ),
      );
  });
  await acceptProfileInvite({
    inviteId: seed.inviteeInviteId,
    user: data.user,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.decisionJoined.name),
        sql`${eventOutbox.payload}->>'inviteId' = ${seed.inviteeInviteId}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the join');
  }

  return {
    ...seed,
    event: {
      id: outboxRow.id,
      name: Events.decisionJoined.name,
      data: Events.decisionJoined.schema.parse(outboxRow.payload),
    },
  };
};
