import {
  acceptProfileInvite,
  declineProfileInvite,
  deleteProfileInvite,
  fanOutToRecipients,
  profileInvitedVerb,
  recordVerbActivity,
} from '@op/common';
import {
  TestProfileUserDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import profileRouter from './index';

const createCaller = createCallerFactory(profileRouter);

type OnTestFinished = (fn: () => void | Promise<void>) => void;

// The invite and its bell row, both through the services that write them.
const seedInviteNotification = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestProfileUserDataManager(task.id, onTestFinished);
  const { profile, adminUser } = await testData.createProfile({
    users: { admin: 1 },
  });
  const invitee = await testData.createStandaloneUser();
  testData.trackProfileInvite(invitee.email, profile.id);

  const callerFor = async (email: string) =>
    createCaller(
      await createTestContextWithSession(
        (await createIsolatedSession(email)).session,
      ),
    );
  const adminCaller = await callerFor(adminUser.email);
  await adminCaller.invite({
    invitations: [{ email: invitee.email, roleId: ROLES.MEMBER.id }],
    profileId: profile.id,
  });
  const invite = await db.query.profileInvites.findFirst({
    where: { profileId: profile.id, email: invitee.email.toLowerCase() },
    columns: { id: true },
  });
  if (!invite) {
    throw new Error('Seed failed: no invite');
  }

  const recorded = await recordVerbActivity({
    definition: profileInvitedVerb,
    payload: { inviteId: invite.id },
    idempotencyKey: randomUUID(),
  });
  if (!recorded) {
    throw new Error('Seed failed: the invite recorded no activity');
  }
  onTestFinished(async () => {
    await db.delete(activities).where(eq(activities.id, recorded.activity.id));
  });
  await fanOutToRecipients({
    activityId: recorded.activity.id,
    recipients: await profileInvitedVerb.resolveRecipients(recorded.context, {
      inviteId: invite.id,
    }),
  });

  const resolvedAt = async () => {
    const [row] = await db
      .select({ resolvedAt: notifications.resolvedAt })
      .from(notifications)
      .where(eq(notifications.activityId, recorded.activity.id));
    return row?.resolvedAt;
  };

  return {
    inviteId: invite.id,
    invitee,
    adminUser,
    adminCaller,
    inviteeCaller: await callerFor(invitee.email),
    resolvedAt,
  };
};

describe.concurrent('invite notifications', () => {
  it('resolves the invite row when the invitee accepts', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedInviteNotification(task, onTestFinished);
    expect(await seed.resolvedAt()).toBeNull();

    await seed.inviteeCaller.acceptInvite({ inviteId: seed.inviteId });

    expect(await seed.resolvedAt()).not.toBeNull();
  });

  it('resolves the invite row when the invitee declines', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedInviteNotification(task, onTestFinished);

    await seed.inviteeCaller.declineInvite({ inviteId: seed.inviteId });

    expect(await seed.resolvedAt()).not.toBeNull();
  });

  it('resolves the invite row when an admin revokes the invite', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedInviteNotification(task, onTestFinished);

    await seed.adminCaller.deleteProfileInvite({ inviteId: seed.inviteId });

    expect(await seed.resolvedAt()).not.toBeNull();
  });
});

const getAuthUser = async (authUserId: string) => {
  const { data } =
    await supabaseTestAdminClient.auth.admin.getUserById(authUserId);
  if (!data.user) {
    throw new Error('Seed failed: no auth user');
  }
  return data.user;
};

describe.concurrent('invite notifications, the bells to refresh', () => {
  it("names the invitee's bell when the invitee accepts", async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedInviteNotification(task, onTestFinished);

    const result = await acceptProfileInvite({
      inviteId: seed.inviteId,
      user: await getAuthUser(seed.invitee.authUserId),
    });

    expect(result.resolvedAuthUserIds).toEqual([seed.invitee.authUserId]);
  });

  it("names the invitee's bell when the invitee declines", async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedInviteNotification(task, onTestFinished);

    const result = await declineProfileInvite({
      inviteId: seed.inviteId,
      user: await getAuthUser(seed.invitee.authUserId),
    });

    expect(result.resolvedAuthUserIds).toEqual([seed.invitee.authUserId]);
  });

  it("names the invitee's bell, not the admin's, when an admin revokes the invite", async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedInviteNotification(task, onTestFinished);

    const result = await deleteProfileInvite({
      inviteId: seed.inviteId,
      user: await getAuthUser(seed.adminUser.authUserId),
    });

    expect(result.resolvedAuthUserIds).toEqual([seed.invitee.authUserId]);
  });
});
