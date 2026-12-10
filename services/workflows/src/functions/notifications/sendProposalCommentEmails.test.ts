import { InngestTestEngine } from '@inngest/test';
import {
  recordNotificationDeliveries,
  updateNotificationPreferences,
} from '@op/common';
import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import {
  notificationsFor,
  seedCommentOnMemberProposal,
} from '../../../testing/proposalComment';
import { handleProposalCommentPosted } from './handleProposalCommentPosted';
import { sendProposalCommentEmails } from './sendProposalCommentEmails';

type PostedEvent = Awaited<
  ReturnType<typeof seedCommentOnMemberProposal>
>['event'];

const notify = async (event: PostedEvent) => {
  await new InngestTestEngine({
    function: handleProposalCommentPosted,
    steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
  }).execute({ events: [event] });

  return {
    name: Events.proposalCommentNotified.name,
    data: event.data,
  };
};

describe.concurrent('sendProposalCommentEmails', () => {
  it('waits for a quiet minute per commenter and proposal, and at most five', () => {
    expect(sendProposalCommentEmails.opts.debounce).toEqual({
      key: 'event.data.authorProfileId + "-" + event.data.proposalId',
      period: '1m',
      timeout: '5m',
    });
  });

  it('emails the proposal author by default', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );

    const { result } = await new InngestTestEngine({
      function: sendProposalCommentEmails,
    }).executeStep('get-email-recipients', { events: [await notify(event)] });

    expect(result).toEqual([
      { authUserId: author.authUserId, email: author.email },
    ]);
  });

  it('does not email an author who turned off proposal and comment emails', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    await updateNotificationPreferences({
      authUserId: author.authUserId,
      patch: { proposalsAndComments: { email: false } },
    });

    const { result } = await new InngestTestEngine({
      function: sendProposalCommentEmails,
    }).executeStep('get-email-recipients', { events: [await notify(event)] });

    expect(result).toEqual([]);
  });

  it('sends one email that covers every comment in a burst', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event, postComment } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    const second = await postComment('A second comment a moment later');
    await notify(event);
    const last = await notify(second.event);

    const { result } = await new InngestTestEngine({
      function: sendProposalCommentEmails,
    }).executeStep('get-pending-emails', { events: [last] });

    const ids = [
      ...(await notificationIdsFor(author.authUserId, event.id)),
      ...(await notificationIdsFor(author.authUserId, second.event.id)),
    ];
    expect(ids).toHaveLength(2);
    expect(result).toEqual([
      {
        authUserId: author.authUserId,
        email: author.email,
        notificationIds: [...ids].sort(),
      },
    ]);
  });

  it('leaves out a notification an earlier email already covered', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event, postComment } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    await notify(event);
    await markEmailed(await notificationIdsFor(author.authUserId, event.id));
    const second = await postComment('A comment after the first email');
    const last = await notify(second.event);

    const { result } = await new InngestTestEngine({
      function: sendProposalCommentEmails,
    }).executeStep('get-pending-emails', { events: [last] });

    const latestIds = await notificationIdsFor(
      author.authUserId,
      second.event.id,
    );
    expect(latestIds).toHaveLength(1);
    expect(result).toEqual([
      {
        authUserId: author.authUserId,
        email: author.email,
        notificationIds: latestIds,
      },
    ]);
  });

  it('sends nothing when no recipient has a pending notification', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    const notified = await notify(event);
    await markEmailed(await notificationIdsFor(author.authUserId, event.id));

    const { result } = await new InngestTestEngine({
      function: sendProposalCommentEmails,
    }).execute({ events: [notified] });

    expect(result).toEqual({ message: '0 proposal comment email(s) sent' });
  });
});

const notificationIdsFor = async (authUserId: string, idempotencyKey: string) =>
  (await notificationsFor(authUserId, idempotencyKey)).map(({ id }) => id);

const markEmailed = async (notificationIds: string[]) =>
  recordNotificationDeliveries(
    notificationIds.map((notificationId) => ({
      notificationId,
      channel: 'email',
      providerMessageId: 'msg-earlier',
      status: 'sent',
    })),
  );
