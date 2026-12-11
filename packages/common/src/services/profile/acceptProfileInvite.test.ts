import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  EntityType,
  eventOutbox,
  profileInvites,
  profileUsers,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import * as outbox from '../notifications/writeOutboxEvent';
import { acceptProfileInvite } from './acceptProfileInvite';

describe('acceptProfileInvite', () => {
  it('stores neither the membership nor its event when the transaction fails', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await decisionData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const decisionProfileId = setup.instance.profileId;
    const invitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(invitee.email, decisionProfileId);
    const [invite] = await db
      .insert(profileInvites)
      .values({
        email: invitee.email,
        profileId: decisionProfileId,
        profileEntityType: EntityType.DECISION,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: setup.organization.profileId,
      })
      .returning();
    if (!invite || !supabaseTestAdminClient) {
      throw new Error('Seed failed');
    }
    const { data } = await supabaseTestAdminClient.auth.admin.getUserById(
      invitee.authUserId,
    );
    if (!data.user) {
      throw new Error('Seed failed: no auth user');
    }
    const { writeOutboxEvent } = outbox;
    // The row is written, then the transaction fails, so both must roll back.
    const writeSpy = vi
      .spyOn(outbox, 'writeOutboxEvent')
      .mockImplementationOnce(async (input) => {
        await writeOutboxEvent(input);
        throw new Error('outbox unavailable');
      });
    onTestFinished(() => writeSpy.mockRestore());

    await expect(
      acceptProfileInvite({ inviteId: invite.id, user: data.user }),
    ).rejects.toThrow('outbox unavailable');

    expect(
      await db
        .select({ id: profileUsers.id })
        .from(profileUsers)
        .where(
          and(
            eq(profileUsers.profileId, decisionProfileId),
            eq(profileUsers.authUserId, invitee.authUserId),
          ),
        ),
    ).toEqual([]);
    expect(
      await db
        .select({ id: eventOutbox.id })
        .from(eventOutbox)
        .where(
          and(
            eq(eventOutbox.eventName, Events.decisionJoined.name),
            sql`${eventOutbox.payload}->>'inviteId' = ${invite.id}`,
          ),
        ),
    ).toEqual([]);
  });
});
