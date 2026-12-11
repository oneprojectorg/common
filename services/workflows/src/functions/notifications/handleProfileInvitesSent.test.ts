import { InngestTestEngine } from '@inngest/test';
import {
  addPhaseInvitee,
  deleteProfileInvite,
  getNotificationChannels,
  profileInvitedVerb,
} from '@op/common';
import { db } from '@op/db/client';
import {
  activities,
  notifications,
  processPhases,
  profileInvites,
  profiles,
} from '@op/db/schema';
import { realtime } from '@op/realtime/server';
import { eq, inArray } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';

import { seedDecisionInvites } from '../../../testing/profileInvites';
import { handleProfileInvitesSent } from './handleProfileInvitesSent';

type InvitesSentEvent = Awaited<
  ReturnType<typeof seedDecisionInvites>
>['event'];

const run = (event: InvitesSentEvent) =>
  new InngestTestEngine({ function: handleProfileInvitesSent }).execute({
    events: [event],
  });

const rowsFor = (authUserId: string) =>
  db
    .select({
      actorId: activities.actorId,
      objectId: activities.objectId,
      targetId: activities.targetId,
      category: notifications.category,
      actionRequired: notifications.actionRequired,
      snapshot: activities.snapshot,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.authUserId, authUserId));

const activitiesFor = (inviteIds: string[]) =>
  db
    .select({ id: activities.id })
    .from(activities)
    .where(inArray(activities.objectId, inviteIds));

describe.concurrent('handleProfileInvitesSent', () => {
  it('asks an invitee with an account to answer the invite', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedDecisionInvites(task, onTestFinished);
    const [inviter] = await db
      .select({ name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, seed.inviterProfileId));
    const [decision] = await db
      .select({ name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, seed.decisionProfileId));

    const { result } = await run(seed.event);

    expect(result).toEqual({
      message: '1 invite notification(s) recorded',
    });
    expect(await rowsFor(seed.invitee.authUserId)).toEqual([
      {
        actorId: seed.inviterProfileId,
        objectId: seed.inviteeInviteId,
        targetId: seed.decisionProfileId,
        category: 'relationshipRequests',
        actionRequired: true,
        snapshot: {
          inviteId: seed.inviteeInviteId,
          inviterName: inviter?.name,
          profileName: decision?.name,
        },
      },
    ]);
    expect(await activitiesFor([seed.newcomerInviteId])).toEqual([]);
  });

  it('writes the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedDecisionInvites(task, onTestFinished);

    await run(seed.event);
    const { result } = await run(seed.event);

    expect(result).toEqual({
      message: '0 invite notification(s) recorded',
    });
    expect(await rowsFor(seed.invitee.authUserId)).toHaveLength(1);
  });

  it('records nothing for an invite accepted before the event ran', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedDecisionInvites(task, onTestFinished);
    await db
      .update(profileInvites)
      .set({ acceptedOn: new Date().toISOString() })
      .where(eq(profileInvites.id, seed.inviteeInviteId));

    await run(seed.event);

    expect(await activitiesFor([seed.inviteeInviteId])).toEqual([]);
    expect(await rowsFor(seed.invitee.authUserId)).toEqual([]);
  });

  it('records nothing for a phase invite, which waits for the decision', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedDecisionInvites(task, onTestFinished);
    const [phase] = await db
      .select({ id: processPhases.id, profileId: processPhases.profileId })
      .from(processPhases)
      .where(eq(processPhases.processInstanceId, seed.processInstanceId));
    if (!phase) {
      throw new Error('Seed failed: the decision has no phase');
    }
    // The place waits on the phase until the person signs up.
    const email = seed.userData.reserveEmail();
    seed.userData.trackProfileInvite(email, phase.profileId);
    await addPhaseInvitee({ user: seed.admin, phaseId: phase.id, email });
    await seed.userData.createStandaloneUser(undefined, email);
    const phaseInvite = await db.query.profileInvites.findFirst({
      where: { profileId: phase.profileId, email: email.toLowerCase() },
      columns: { id: true },
    });
    if (!phaseInvite) {
      throw new Error('Seed failed: no phase invite');
    }

    await run({
      ...seed.event,
      data: { ...seed.event.data, inviteIds: [phaseInvite.id] },
    });

    expect(await activitiesFor([phaseInvite.id])).toEqual([]);
  });
});

describe('handleProfileInvitesSent while the invite is answered', () => {
  it('records no notification when the invite is revoked before the insert', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedDecisionInvites(task, onTestFinished);
    const { resolveRecipients } = profileInvitedVerb;
    const spy = vi
      .spyOn(profileInvitedVerb, 'resolveRecipients')
      .mockImplementation(async (context, payload) => {
        const recipients = await resolveRecipients(context, payload);
        if (payload.inviteId === seed.inviteeInviteId) {
          await db
            .delete(profileInvites)
            .where(eq(profileInvites.id, seed.inviteeInviteId));
        }
        return recipients;
      });
    onTestFinished(() => spy.mockRestore());

    const { result } = await run(seed.event);

    expect(result).toEqual({ message: '0 invite notification(s) recorded' });
    expect(await rowsFor(seed.invitee.authUserId)).toEqual([]);
  });

  it('resolves the row when the invite is revoked during the insert', async ({
    task,
    onTestFinished,
  }) => {
    const seed = await seedDecisionInvites(task, onTestFinished);
    const { getClosedReason } = profileInvitedVerb;
    if (!getClosedReason) {
      throw new Error('The verb has no getClosedReason');
    }
    let revoked: Promise<unknown> = Promise.resolve();
    const spy = vi
      .spyOn(profileInvitedVerb, 'getClosedReason')
      .mockImplementation(async (input) => {
        const reason = await getClosedReason(input);
        if (input.payload.inviteId === seed.inviteeInviteId) {
          revoked = deleteProfileInvite({
            inviteId: seed.inviteeInviteId,
            user: seed.admin,
          });
          await sleep(300);
        }
        return reason;
      });
    onTestFinished(() => spy.mockRestore());

    await run(seed.event);
    await revoked;

    const rows = await db
      .select({ resolvedAt: notifications.resolvedAt })
      .from(notifications)
      .where(eq(notifications.authUserId, seed.invitee.authUserId));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.resolvedAt).not.toBeNull();
  });
});

describe('handleProfileInvitesSent realtime', () => {
  it("refreshes the invitee's bell after the invite row is written", async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    const publishMany = vi
      .spyOn(realtime, 'publishMany')
      .mockResolvedValue(undefined);
    onTestFinished(() => {
      publishMany.mockRestore();
      vi.unstubAllEnvs();
    });
    const seed = await seedDecisionInvites(task, onTestFinished);

    await run(seed.event);

    expect(publishMany).toHaveBeenCalledWith(
      getNotificationChannels({ authUserIds: [seed.invitee.authUserId] }),
      { mutationId: expect.any(String) },
    );
  });
});
