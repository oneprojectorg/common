import { InngestTestEngine } from '@inngest/test';
import { describe, expect, it } from 'vitest';

import { replyTo } from '../../../testing/postComment';
import { seedFollowedProject } from '../../../testing/projectUpdate';
import { sendPostCommentNotification } from './sendPostCommentNotification';

const getRecipients = async (
  event: Awaited<ReturnType<typeof replyTo>>['event'],
) => {
  const { result } = await new InngestTestEngine({
    function: sendPostCommentNotification,
  }).executeStep('get-recipients', { events: [event] });

  return result;
};

describe.concurrent('sendPostCommentNotification on a project', () => {
  it('emails the Admins of the organization whose update gets a reply', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, project, steward, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const coSteward = await testData.addSteward({ project });
    const { postId } = await postUpdate();
    const { event } = await replyTo({
      parentPostId: postId,
      authUserId: coSteward.admin.id,
      content: 'We can help on Saturday',
      onTestFinished,
    });

    expect(await getRecipients(event)).toEqual([
      expect.objectContaining({ authUserId: steward.admin.id }),
    ]);
  });

  it('does not email the person who replied for another organization, though they are an Admin of the one that posted', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, project, steward, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const coSteward = await testData.addSteward({ project });
    const { postId } = await postUpdate();
    await testData.addOrganizationMember({
      user: steward.admin,
      organizationId: coSteward.organizationId,
      role: 'Admin',
    });
    const { event } = await replyTo({
      parentPostId: postId,
      authUserId: steward.admin.id,
      authorProfileId: coSteward.profileId,
      content: 'Our other organization can help',
      onTestFinished,
    });

    expect(event.data).toMatchObject({
      authorProfileId: coSteward.profileId,
      posterAuthUserId: steward.admin.id,
    });
    expect(await getRecipients(event)).toEqual([]);
  });
});
