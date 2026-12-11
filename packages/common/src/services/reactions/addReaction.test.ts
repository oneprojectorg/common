import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { eventOutbox, postReactions } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { getCurrentProfileId } from '../access';
import * as outbox from '../notifications/writeOutboxEvent';
import { createPost } from '../posts/createPost';
import { addReaction } from './addReaction';

const reactionRowsForPost = (postId: string) =>
  db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.postReactionAdded.name),
        sql`${eventOutbox.payload}->>'postId' = ${postId}`,
      ),
    );

describe('addReaction outbox write', () => {
  it('writes one post/reaction-added outbox row with the reaction', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const post = await createPost({
      content: 'An update from the admins',
      profileId: setup.instance.profileId,
      authUserId: setup.user.id,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberProfileId = await getCurrentProfileId(member.authUserId);

    await addReaction({
      postId: post.id,
      profileId: memberProfileId,
      reactionType: 'like',
    });

    const rows = await reactionRowsForPost(post.id);
    expect(rows).toHaveLength(1);
    const [reaction] = await db
      .select({ id: postReactions.id })
      .from(postReactions)
      .where(eq(postReactions.postId, post.id));
    expect(rows[0]!.payload).toEqual({
      sourceProfileId: memberProfileId,
      postId: post.id,
      reactionId: reaction?.id,
      reactionType: 'like',
    });
  });

  it('rolls back the reaction and the outbox row together', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const post = await createPost({
      content: 'An update from the admins',
      profileId: setup.instance.profileId,
      authUserId: setup.user.id,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberProfileId = await getCurrentProfileId(member.authUserId);

    const { writeOutboxEvent } = outbox;
    const spy = vi
      .spyOn(outbox, 'writeOutboxEvent')
      .mockImplementationOnce(async (input) => {
        await writeOutboxEvent(input);
        throw new Error('fails after the outbox insert');
      });
    onTestFinished(() => spy.mockRestore());

    await expect(
      addReaction({
        postId: post.id,
        profileId: memberProfileId,
        reactionType: 'like',
      }),
    ).rejects.toThrow('fails after the outbox insert');

    const reactions = await db
      .select({ id: postReactions.id })
      .from(postReactions)
      .where(eq(postReactions.postId, post.id));
    expect(reactions).toEqual([]);
    expect(await reactionRowsForPost(post.id)).toEqual([]);
  });
});
