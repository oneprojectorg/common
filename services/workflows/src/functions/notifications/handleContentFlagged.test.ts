import { InngestTestEngine } from '@inngest/test';
import {
  createPost,
  detachProposalForModeration,
  listNotifications,
  markFlagDismissed,
} from '@op/common';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  flagItem,
  readUserId,
  seedFlaggedProposal,
} from '../../../testing/contentFlagged';
import { seedCommentOnMemberProposal } from '../../../testing/proposalComment';
import { handleContentFlagged } from './handleContentFlagged';

type FlaggedEvent = Awaited<ReturnType<typeof flagItem>>['event'];

const run = (event: FlaggedEvent) =>
  new InngestTestEngine({ function: handleContentFlagged }).execute({
    events: [event],
  });

// Each test seeds its own users, so a user's rows all come from that test.
const rowsFor = (authUserId: string) =>
  db
    .select({
      actorId: activities.actorId,
      category: notifications.category,
      snapshot: activities.snapshot,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.authUserId, authUserId));

describe.concurrent('handleContentFlagged', () => {
  it('tells the author their proposal is hidden while it is reviewed', async ({
    task,
    onTestFinished,
  }) => {
    const { event, admin, author, proposal } = await seedFlaggedProposal(
      task,
      onTestFinished,
    );

    const { result } = await run(event);

    expect(result).toEqual({
      message: '1 content flagged notification(s) recorded',
    });
    expect(await rowsFor(author.authUserId)).toEqual([
      {
        actorId: null,
        category: 'processUpdates',
        snapshot: {
          contentType: 'proposal',
          label: `Shade Trees ${task.id}`,
          decisionSlug: expect.any(String),
          proposalProfileId: proposal.profileId,
        },
      },
    ]);
    expect(await rowsFor(admin.id)).toEqual([]);
  });

  it('leaves out the link to a proposal that moderation took down', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author, proposal } = await seedFlaggedProposal(
      task,
      onTestFinished,
    );
    await detachProposalForModeration({ proposalId: proposal.id });

    await run(event);

    expect(await rowsFor(author.authUserId)).toEqual([
      expect.objectContaining({
        snapshot: {
          contentType: 'proposal',
          label: `Shade Trees ${task.id}`,
          decisionSlug: null,
          proposalProfileId: null,
        },
      }),
    ]);
  });

  it('writes the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author } = await seedFlaggedProposal(task, onTestFinished);

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 content flagged notification(s) recorded',
    });
    expect(await rowsFor(author.authUserId)).toHaveLength(1);
  });

  it('labels a flagged reply with its excerpt', async ({
    task,
    onTestFinished,
  }) => {
    const { author, postId } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    const reply = await createPost({
      content: 'A reply from the author',
      attachmentIds: [],
      parentPostId: postId,
      authUserId: author.authUserId,
    });
    const { event } = await flagItem('post', reply.id, onTestFinished);

    await run(event);

    expect(await rowsFor(author.authUserId)).toEqual([
      {
        actorId: null,
        category: 'processUpdates',
        snapshot: expect.objectContaining({
          contentType: 'comment',
          label: 'A reply from the author',
        }),
      },
    ]);
  });

  it('tells the account holder their account is flagged', async ({
    task,
    onTestFinished,
  }) => {
    const { author } = await seedFlaggedProposal(task, onTestFinished);
    const { event } = await flagItem(
      'user',
      await readUserId(author.authUserId),
      onTestFinished,
    );

    await run(event);

    expect(await rowsFor(author.authUserId)).toContainEqual({
      actorId: null,
      category: 'processUpdates',
      snapshot: {
        contentType: 'account',
        label: null,
        decisionSlug: null,
        proposalProfileId: null,
      },
    });
  });

  it('records nothing for a flag dismissed before the event ran', async ({
    task,
    onTestFinished,
  }) => {
    const { event, flagId, author } = await seedFlaggedProposal(
      task,
      onTestFinished,
    );
    await markFlagDismissed(flagId);

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Flag no longer stands; no notification',
    });
    expect(await rowsFor(author.authUserId)).toEqual([]);
  });

  it('hides the notification once the flag is dismissed', async ({
    task,
    onTestFinished,
  }) => {
    const { event, flagId, author } = await seedFlaggedProposal(
      task,
      onTestFinished,
    );
    await run(event);
    expect(
      (await listNotifications({ authUserId: author.authUserId })).items,
    ).toHaveLength(1);

    await markFlagDismissed(flagId);

    expect(
      (await listNotifications({ authUserId: author.authUserId })).items,
    ).toEqual([]);
  });
});
