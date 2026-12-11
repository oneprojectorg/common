import { getIndividualProfileId, inviteUsersToProfile } from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  activities,
  eventOutbox,
  profileInvites,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { Events } from '@op/events';
import { and, eq, inArray, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

// The consumer reads only the ids; the test env has no app URL for the email.
const invitesSentIdsSchema = Events.profileInviteSent.schema.pick({
  senderProfileId: true,
  inviteIds: true,
});

// Through the invite service, so the event comes from a real outbox row.
export const seedDecisionInvites = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
  const userData = new TestProfileUserDataManager(task.id, onTestFinished);
  const setup = await decisionData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
  });
  const decisionProfileId = setup.instance.profileId;
  const inviterProfileId = await getIndividualProfileId(setup.user.id);

  const invitee = await userData.createStandaloneUser();
  const newcomerEmail = userData.reserveEmail();
  userData.trackProfileInvite(invitee.email, decisionProfileId);
  userData.trackProfileInvite(newcomerEmail, decisionProfileId);
  userData.trackAllowListEmail(newcomerEmail);

  await inviteUsersToProfile({
    invitations: [invitee.email, newcomerEmail].map((email) => ({
      email,
      roleId: ROLES.MEMBER.id,
    })),
    profileId: decisionProfileId,
    requesterProfileId: inviterProfileId,
    user: setup.user,
  });

  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.profileInviteSent.name),
        sql`${eventOutbox.payload}->>'senderProfileId' = ${inviterProfileId}`,
      ),
    );
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the invites');
  }
  const event = {
    id: outboxRow.id,
    name: Events.profileInviteSent.name,
    data: invitesSentIdsSchema.parse(outboxRow.payload),
  };

  const invites = await db
    .select({ id: profileInvites.id, email: profileInvites.email })
    .from(profileInvites)
    .where(eq(profileInvites.profileId, decisionProfileId));
  const inviteIdOf = (email: string) => {
    const invite = invites.find((row) => row.email === email.toLowerCase());
    if (!invite) {
      throw new Error(`Seed failed: no invite for ${email}`);
    }
    return invite.id;
  };

  onTestFinished(async () => {
    await db.delete(activities).where(
      and(
        eq(activities.objectType, 'profileInvite'),
        inArray(
          activities.objectId,
          invites.map(({ id }) => id),
        ),
      ),
    );
  });

  return {
    event,
    inviterProfileId,
    decisionProfileId,
    processInstanceId: setup.instance.instance.id,
    admin: setup.user,
    userData,
    invitee,
    inviteeInviteId: inviteIdOf(invitee.email),
    newcomerInviteId: inviteIdOf(newcomerEmail),
  };
};
