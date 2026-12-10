import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { getCurrentProfileId } from '../access';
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
    expect(rows[0]!.payload).toEqual({
      sourceProfileId: memberProfileId,
      postId: post.id,
      reactionType: 'like',
    });
  });
});
