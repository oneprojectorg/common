import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { permission } from 'access-zones';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { getIndividualProfileId } from '../access';
import { decisionPermission } from '../decision/permissions';
import * as outbox from '../notifications/writeOutboxEvent';
import { createProfileInvites } from './inviteUsersToProfile';

const invitesSentPayloads = (senderProfileId: string) =>
  db
    .select({ payload: eventOutbox.payload })
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.profileInviteSent.name),
        sql`${eventOutbox.payload}->>'senderProfileId' = ${senderProfileId}`,
      ),
    )
    .then((rows) => rows.map(({ payload }) => payload));

const setUpDecision = async ({
  taskId,
  onTestFinished,
  status,
}: {
  taskId: string;
  onTestFinished: (fn: () => void | Promise<void>) => void;
  status?: ProcessStatus;
}) => {
  const decisionData = new TestDecisionsDataManager(taskId, onTestFinished);
  const testData = new TestProfileUserDataManager(taskId, onTestFinished);
  const setup = await decisionData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status,
  });
  const profileId = setup.instance.profileId;
  const requesterProfileId = await getIndividualProfileId(setup.user.id);
  onTestFinished(async () => {
    await db
      .delete(eventOutbox)
      .where(
        sql`${eventOutbox.payload}->>'senderProfileId' = ${requesterProfileId}`,
      );
  });

  return {
    profileId,
    requester: { requesterProfileId, user: setup.user },
    createInvitee: async () => {
      const invitee = await testData.createStandaloneUser();
      testData.trackProfileInvite(invitee.email, profileId);
      return invitee;
    },
  };
};

describe.concurrent('createProfileInvites, for an invitation without a role', () => {
  it('stores no role and the granted permissions', async ({
    task,
    onTestFinished,
  }) => {
    const { profileId, requester, createInvitee } = await setUpDecision({
      taskId: task.id,
      onTestFinished,
    });
    const invitee = await createInvitee();

    const permissions = {
      profile: permission.READ,
      decisions: permission.READ | decisionPermission.VOTE,
    };

    const result = await createProfileInvites({
      invitations: [{ email: invitee.email, permissions }],
      profileId,
      ...requester,
    });

    expect(result.details.successful).toEqual([invitee.email.toLowerCase()]);

    const invite = await db.query.profileInvites.findFirst({
      where: { profileId, email: invitee.email.toLowerCase() },
    });
    expect(invite?.accessRoleId).toBeNull();
    expect(invite?.metadata).toEqual({ permissions });
  });

  it('refuses an unknown zone name, and stores nothing', async ({
    task,
    onTestFinished,
  }) => {
    const { profileId, requester, createInvitee } = await setUpDecision({
      taskId: task.id,
      onTestFinished,
    });
    const invitee = await createInvitee();

    await expect(
      createProfileInvites({
        invitations: [
          {
            email: invitee.email,
            permissions: { noSuchZone: permission.READ },
          },
        ],
        profileId,
        ...requester,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });

    const invites = await db.query.profileInvites.findMany({
      where: { profileId },
    });
    expect(invites).toHaveLength(0);
  });

  it('writes the invites-sent event with the invites it stores', async ({
    task,
    onTestFinished,
  }) => {
    const { profileId, requester, createInvitee } = await setUpDecision({
      taskId: task.id,
      onTestFinished,
      status: ProcessStatus.PUBLISHED,
    });
    const invitee = await createInvitee();

    await createProfileInvites({
      invitations: [
        { email: invitee.email, permissions: { decisions: permission.READ } },
      ],
      profileId,
      ...requester,
    });

    const [invite] = await db.query.profileInvites.findMany({
      where: { profileId },
      columns: { id: true },
    });
    expect(await invitesSentPayloads(requester.requesterProfileId)).toEqual([
      expect.objectContaining({
        senderProfileId: requester.requesterProfileId,
        inviteIds: [invite?.id],
        invitations: [
          expect.objectContaining({ email: invitee.email.toLowerCase() }),
        ],
      }),
    ]);
  });

  // Stubs the shared outbox writer, so it must not run beside a sibling.
  it(
    'stores neither the invite nor its event when the transaction fails',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const { profileId, requester, createInvitee } = await setUpDecision({
        taskId: task.id,
        onTestFinished,
        status: ProcessStatus.PUBLISHED,
      });
      const invitee = await createInvitee();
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
        createProfileInvites({
          invitations: [
            {
              email: invitee.email,
              permissions: { decisions: permission.READ },
            },
          ],
          profileId,
          ...requester,
        }),
      ).rejects.toThrow('outbox unavailable');

      expect(
        await db.query.profileInvites.findMany({ where: { profileId } }),
      ).toEqual([]);
      expect(await invitesSentPayloads(requester.requesterProfileId)).toEqual(
        [],
      );
    },
  );

  it('queues the invite during a draft unless it grants decisions admin', async ({
    task,
    onTestFinished,
  }) => {
    const { profileId, requester, createInvitee } = await setUpDecision({
      taskId: task.id,
      onTestFinished,
      status: ProcessStatus.DRAFT,
    });

    const readerInvitee = await createInvitee();
    const adminInvitee = await createInvitee();

    await createProfileInvites({
      invitations: [
        {
          email: readerInvitee.email,
          permissions: { decisions: permission.READ },
        },
        {
          email: adminInvitee.email,
          permissions: { decisions: permission.READ | permission.ADMIN },
        },
      ],
      profileId,
      ...requester,
    });

    expect(await invitesSentPayloads(requester.requesterProfileId)).toEqual([
      expect.objectContaining({
        invitations: [
          expect.objectContaining({
            email: adminInvitee.email.toLowerCase(),
          }),
        ],
      }),
    ]);
  });
});
