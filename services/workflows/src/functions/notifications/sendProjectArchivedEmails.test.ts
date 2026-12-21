import { InngestTestEngine } from '@inngest/test';
import {
  listUndeliveredActivityNotifications,
  recordNotificationDeliveries,
  restoreProject,
  updateNotificationPreferences,
} from '@op/common';
import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import { seedArchivedProject } from '../../../testing/projectArchive';
import { getPersonProfileId } from '../../../testing/projectUpdate';
import { notificationsFor } from '../../../testing/proposalComment';
import { handleProjectArchived } from './handleProjectArchived';
import { sendProjectArchivedEmails } from './sendProjectArchivedEmails';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/**
 * A followed project that its steward Admin, who also follows it, archived,
 * and the archive's in-app notifications exist. Returns the email request that
 * follows.
 */
const seedNotifiedArchive = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const seed = await seedArchivedProject(task, onTestFinished);
  await seed.follow(await getPersonProfileId(seed.steward.admin));
  const archivedEvent = await seed.archive();

  await new InngestTestEngine({
    function: handleProjectArchived,
    steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
  }).execute({ events: [archivedEvent] });

  const emailRequest = {
    name: Events.projectArchiveNotified.name,
    data: { ...archivedEvent.data, archiveEventId: archivedEvent.id },
  };

  return { ...seed, emailRequest };
};

const runStep = (
  stepId: string,
  emailRequest: Awaited<ReturnType<typeof seedNotifiedArchive>>['emailRequest'],
) =>
  new InngestTestEngine({
    function: sendProjectArchivedEmails,
  }).executeStep(stepId, { events: [emailRequest] });

describe.concurrent('sendProjectArchivedEmails', () => {
  it('emails each person and each organization Admin that follows the project, and not the steward who archived', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, followingOrganization, emailRequest } =
      await seedNotifiedArchive(task, onTestFinished);

    const { result } = await runStep('get-pending-emails', emailRequest);

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          authUserId: follower.id,
          email: follower.email,
        }),
        expect.objectContaining({
          authUserId: followingOrganization.admin.id,
          email: followingOrganization.admin.email,
        }),
      ]),
    );
    expect(result).toHaveLength(2);
  });

  it('keeps the in-app notification but sends no email to a follower who turned off emails about things they follow', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, followingOrganization, emailRequest } =
      await seedNotifiedArchive(task, onTestFinished);
    await updateNotificationPreferences({
      authUserId: follower.id,
      patch: { thingsYouFollow: { email: false } },
    });

    const { result } = await runStep('get-pending-emails', emailRequest);

    expect(
      await notificationsFor(follower.id, emailRequest.data.archiveEventId),
    ).toHaveLength(1);
    expect(result).toEqual([
      expect.objectContaining({ authUserId: followingOrganization.admin.id }),
    ]);
  });

  it('does not email a follower again once the email for the archive is recorded', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, emailRequest } = await seedNotifiedArchive(
      task,
      onTestFinished,
    );
    const undelivered = await listUndeliveredActivityNotifications({
      channel: 'email',
      idempotencyKey: emailRequest.data.archiveEventId,
    });
    await recordNotificationDeliveries(
      undelivered
        .filter(({ authUserId }) => authUserId === follower.id)
        .map(({ id }) => ({
          notificationId: id,
          channel: 'email',
          status: 'sent',
        })),
    );

    const { result } = await runStep('get-pending-emails', emailRequest);

    expect(result).not.toContainEqual(
      expect.objectContaining({ authUserId: follower.id }),
    );
    expect(result).toHaveLength(1);
  });

  it('sends nothing when the project was restored before the email runs', async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward, emailRequest } = await seedNotifiedArchive(
      task,
      onTestFinished,
    );
    await restoreProject({ user: steward.admin, projectId: project.id });

    const { result } = await new InngestTestEngine({
      function: sendProjectArchivedEmails,
    }).execute({ events: [emailRequest] });

    expect(result).toEqual({
      message: 'Project is no longer archived; no email sent',
    });
  });
});
