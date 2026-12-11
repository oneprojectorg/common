import { InngestTestEngine } from '@inngest/test';
import { db } from '@op/db/client';
import {
  activities,
  notifications,
  proposalRelationships,
} from '@op/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedProposalMerge } from '../../../testing/proposalMerge';
import { handleProposalMerged } from './handleProposalMerged';

const run = (event: Awaited<ReturnType<typeof seedProposalMerge>>['event']) =>
  new InngestTestEngine({ function: handleProposalMerged }).execute({
    events: [event],
  });

const audiencesFor = (authUserId: string) =>
  db
    .select({ audience: sql<string>`${activities.snapshot}->>'audience'` })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.verb, 'proposal/merged'),
      ),
    )
    .then((rows) => rows.map(({ audience }) => audience));

describe.concurrent('handleProposalMerged', () => {
  it('tells each side of the merge its own version', async ({
    task,
    onTestFinished,
  }) => {
    const { event, sourceAuthor, targetAuthor, admin } =
      await seedProposalMerge(task, onTestFinished);

    const { result } = await run(event);

    expect(result).toEqual({ message: '2 merge notification(s) recorded' });
    expect(await audiencesFor(sourceAuthor.authUserId)).toEqual(['source']);
    expect(await audiencesFor(targetAuthor.authUserId)).toEqual(['target']);
    expect(await audiencesFor(admin.id)).toEqual([]);
  });

  it('writes each activity and notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, sourceAuthor, targetAuthor } = await seedProposalMerge(
      task,
      onTestFinished,
    );

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({ message: '0 merge notification(s) recorded' });
    expect(await audiencesFor(sourceAuthor.authUserId)).toHaveLength(1);
    expect(await audiencesFor(targetAuthor.authUserId)).toHaveLength(1);
  });

  it('gives an author of both proposals only the source version', async ({
    task,
    onTestFinished,
  }) => {
    const { event, testData, sourceAuthor, target } = await seedProposalMerge(
      task,
      onTestFinished,
    );
    await testData.grantProfileAccess(
      target.profileId,
      sourceAuthor.authUserId,
      sourceAuthor.email,
      false,
    );

    await run(event);

    expect(await audiencesFor(sourceAuthor.authUserId)).toEqual(['source']);
  });

  it('records nothing for a merge that was undone', async ({
    task,
    onTestFinished,
  }) => {
    const { event, relationshipId, sourceAuthor, targetAuthor } =
      await seedProposalMerge(task, onTestFinished);
    await db
      .update(proposalRelationships)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(proposalRelationships.id, relationshipId));

    const { result } = await run(event);

    expect(result).toEqual({ message: '0 merge notification(s) recorded' });
    expect(await audiencesFor(sourceAuthor.authUserId)).toEqual([]);
    expect(await audiencesFor(targetAuthor.authUserId)).toEqual([]);
  });
});
