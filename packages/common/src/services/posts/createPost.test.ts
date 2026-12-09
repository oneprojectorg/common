import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { eventOutbox, posts } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { createPost } from './createPost';

const outboxWrite = vi.hoisted(() => ({ shouldFail: false }));

vi.mock('../notifications', async (importOriginal) => {
  const original = await importOriginal<typeof import('../notifications')>();
  return {
    ...original,
    writeOutboxEvent: (
      ...args: Parameters<typeof original.writeOutboxEvent>
    ) =>
      outboxWrite.shouldFail
        ? Promise.reject(new Error('outbox write failed'))
        : original.writeOutboxEvent(...args),
  };
});

const outboxRowsForPost = async (postId: string) =>
  db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${postId}`);

const cleanOutboxRowsForPost = (
  postId: string,
  onFinished: (fn: () => void | Promise<void>) => void,
) => {
  onFinished(async () => {
    await db
      .delete(eventOutbox)
      .where(sql`${eventOutbox.payload}->>'postId' = ${postId}`);
  });
};

describe('createPost outbox write', () => {
  it('writes a proposalComment/posted outbox row with the post', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Outbox target' },
    });

    const post = await createPost({
      content: 'A comment on the proposal',
      profileId: proposal.profileId,
      proposalId: proposal.id,
      authUserId: setup.user.id,
    });
    cleanOutboxRowsForPost(post.id, onTestFinished);

    const rows = await outboxRowsForPost(post.id);

    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.eventName).toBe(Events.proposalCommentPosted.name);
    expect(row.payload).toMatchObject({
      postId: post.id,
      proposalId: proposal.id,
    });
    expect(row.sentAt).toBeNull();
    expect(row.attempts).toBe(0);
  });

  it('writes no outbox row for a decision update', async ({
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
      profileId: setup.instance.instance.profileId,
      authUserId: setup.user.id,
    });

    const rows = await outboxRowsForPost(post.id);

    expect(rows).toHaveLength(0);
  });

  it('saves no comment when the outbox write fails', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: `Rollback target ${task.id}` },
    });
    const content = `A comment that must roll back ${task.id}`;
    outboxWrite.shouldFail = true;
    onTestFinished(() => {
      outboxWrite.shouldFail = false;
    });

    await expect(
      createPost({
        content,
        attachmentIds: [],
        profileId: proposal.profileId,
        proposalId: proposal.id,
        authUserId: setup.user.id,
      }),
    ).rejects.toThrow('outbox write failed');

    const saved = await db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.content, content));
    expect(saved).toEqual([]);
  });
});
