import { InngestTestEngine } from '@inngest/test';
import { OPBatchSend } from '@op/emails';
import { describe, expect, it, vi } from 'vitest';

import { replyTo, seedOrganizationPost } from '../../../testing/postComment';
import { seedFollowedProject } from '../../../testing/projectUpdate';
import { sendPostCommentNotification } from './sendPostCommentNotification';

vi.mock('@op/emails', async (importOriginal) => {
  const emails = await importOriginal<typeof import('@op/emails')>();
  return {
    ...emails,
    OPBatchSend: vi.fn(async () => ({ data: [], errors: [] })),
    // Returns its props, so a test reads them without rendering the email.
    CommentNotificationEmail: Object.assign(
      vi.fn((props) => props),
      { subject: emails.CommentNotificationEmail.subject },
    ),
  };
});

/** The props of each email that the reply sent to `to`. */
const sendEmails = async ({
  event,
  to,
}: {
  event: Awaited<ReturnType<typeof replyTo>>['event'];
  to: string;
}) => {
  await new InngestTestEngine({
    function: sendPostCommentNotification,
  }).execute({ events: [event] });

  return vi
    .mocked(OPBatchSend)
    .mock.calls.flatMap(([emails]) => emails)
    .filter((email) => email.to === to)
    .map(({ component }) => component());
};

const getRecipients = async (
  event: Awaited<ReturnType<typeof replyTo>>['event'],
) => {
  const { result } = await new InngestTestEngine({
    function: sendPostCommentNotification,
  }).executeStep('get-recipients', { events: [event] });

  return result;
};

describe.concurrent('sendPostCommentNotification links', () => {
  it('links a reply on a project update to the project page', async ({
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

    if (!steward.admin.email) {
      throw new Error('Seed failed: the steward Admin has no email');
    }
    const emails = await sendEmails({ event, to: steward.admin.email });

    expect(emails).toEqual([
      expect.objectContaining({
        postUrl: expect.stringMatching(
          new RegExp(`/projects/${project.slug}$`),
        ),
      }),
    ]);
  });

  it('links a reply on an organization post to the post', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, member, parentPostId } = await seedOrganizationPost(
      task,
      onTestFinished,
    );
    const { event } = await replyTo({
      parentPostId,
      authUserId: member.authUserId,
      content: 'I can bring gloves',
      onTestFinished,
    });

    const emails = await sendEmails({ event, to: admin.email });

    expect(emails).toEqual([
      expect.objectContaining({
        postUrl: expect.stringMatching(
          new RegExp(`/profile/[^/]+/posts/${parentPostId}$`),
        ),
      }),
    ]);
  });
});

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
