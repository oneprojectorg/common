import { InngestTestEngine } from '@inngest/test';
import { createAutomatedFlag } from '@op/common';
import { db } from '@op/db/client';
import {
  ProcessStatus,
  activities,
  moderationFlags,
  notifications,
} from '@op/db/schema';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedDecisionUpdate } from '../../../testing/decisionUpdate';
import { handleDecisionUpdatePosted } from './handleDecisionUpdatePosted';

const run = (event: Awaited<ReturnType<typeof seedDecisionUpdate>>['event']) =>
  new InngestTestEngine({ function: handleDecisionUpdatePosted }).execute({
    events: [event],
  });

const categoriesFor = (authUserId: string, idempotencyKey: string) =>
  db
    .select({ category: notifications.category })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.idempotencyKey, idempotencyKey),
      ),
    )
    .then((rows) => rows.map(({ category }) => category));

describe.concurrent('handleDecisionUpdatePosted', () => {
  it('tells the participants and leaves out the author', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author, member } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );

    const { result } = await run(event);

    expect(result).toEqual({
      message: expect.stringMatching(
        /^[1-9]\d* decision update notification\(s\) recorded$/,
      ),
    });
    expect(await categoriesFor(member.authUserId, event.id)).toEqual([
      'processUpdates',
    ]);
    expect(await categoriesFor(author.id, event.id)).toEqual([]);
  });

  it('writes each notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, member } = await seedDecisionUpdate(task, onTestFinished);

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 decision update notification(s) recorded',
    });
    expect(await categoriesFor(member.authUserId, event.id)).toHaveLength(1);
  });

  it('records nothing for an update moderation hides', async ({
    task,
    onTestFinished,
  }) => {
    const { event, postId, member } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: postId,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Moderation hides the update; no notification',
    });
    expect(await categoriesFor(member.authUserId, event.id)).toEqual([]);
  });

  it('records nothing for an update in a draft decision', async ({
    task,
    onTestFinished,
  }) => {
    const { event, member } = await seedDecisionUpdate(task, onTestFinished, {
      status: ProcessStatus.DRAFT,
    });

    const { result } = await run(event);

    expect(result).toEqual({ message: 'Decision is a draft; no notification' });
    expect(await categoriesFor(member.authUserId, event.id)).toEqual([]);
  });

  it('records nothing when the target is not a decision', async ({
    task,
    onTestFinished,
  }) => {
    const { event, member } = await seedDecisionUpdate(task, onTestFinished);

    const { result } = await run({
      ...event,
      data: { ...event.data, targetProfileId: event.data.authorProfileId },
    });

    expect(result).toEqual({
      message: 'Update or decision is gone; nothing recorded',
    });
    expect(await categoriesFor(member.authUserId, event.id)).toEqual([]);
  });
});
