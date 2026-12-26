import { InngestTestEngine } from '@inngest/test';
import { updateNotificationPreferences } from '@op/common';
import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import { seedFollowedProject } from '../../../testing/projectUpdate';
import { handleProjectUpdatePosted } from './handleProjectUpdatePosted';
import { sendProjectUpdateEmails } from './sendProjectUpdateEmails';

type PostedEvent = Awaited<
  ReturnType<Awaited<ReturnType<typeof seedFollowedProject>>['postUpdate']>
>['event'];

const notify = async (event: PostedEvent) => {
  await new InngestTestEngine({
    function: handleProjectUpdatePosted,
    steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
  }).execute({ events: [event] });

  return { name: Events.projectUpdateNotified.name, data: event.data };
};

describe.concurrent('sendProjectUpdateEmails', () => {
  it('waits for a quiet minute per author and project, and at most five', () => {
    expect(sendProjectUpdateEmails.opts.debounce).toEqual({
      key: 'event.data.authorProfileId + "-" + event.data.projectProfileId',
      period: '1m',
      timeout: '5m',
    });
  });

  it('emails every follower by default', async ({ task, onTestFinished }) => {
    const { follower, followingOrganization, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const { event } = await postUpdate();

    const { result } = await new InngestTestEngine({
      function: sendProjectUpdateEmails,
    }).executeStep('get-pending-emails', { events: [await notify(event)] });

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

  it('does not email a follower who turned off emails about things they follow', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    await updateNotificationPreferences({
      authUserId: follower.id,
      patch: { thingsYouFollow: { email: false } },
    });
    const { event } = await postUpdate();

    const { result } = await new InngestTestEngine({
      function: sendProjectUpdateEmails,
    }).executeStep('get-email-recipients', { events: [await notify(event)] });

    expect(result).not.toContainEqual(
      expect.objectContaining({ authUserId: follower.id }),
    );
  });
});
